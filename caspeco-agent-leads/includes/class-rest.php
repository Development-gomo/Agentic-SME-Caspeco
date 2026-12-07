<?php
/**
 * REST endpoint: POST /wp-json/caspeco-agent/v1/demo-request
 *
 * Receives the HMAC-signed LeadForwardPayload from the Next.js agent layer and emails it.
 * Lead data is not stored. Personal data is never logged. The only state kept is short-lived
 * transients keyed by hashes (rate limits) or by lead id (duplicate detection).
 *
 * @package Caspeco_Agent_Leads
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * REST route, signature check, validation and mail delivery.
 */
final class Caspeco_Agent_Leads_Rest {

	const REST_NAMESPACE = 'caspeco-agent/v1';
	const ROUTE          = '/demo-request';

	/** Allowed clock skew in seconds (matches LIMITS.hmacMaxSkewSeconds in the Next.js config). */
	const MAX_SKEW = 300;

	/**
	 * Default throttles (same numbers as DEMO_REQUEST_LIMITS in the Next.js lib/agent/rate-limit.ts).
	 * Primary: per lower-cased email address. Secondary: a loose per-client-IP ceiling, because MCP
	 * requests arrive from AI platforms' shared egress IPs. Override with the filters
	 * caspeco_agent_leads_email_rate_limit / _email_rate_window and
	 * caspeco_agent_leads_rate_limit / _rate_window (IP ceiling).
	 */
	const RATE_LIMIT_EMAIL  = 2;
	const RATE_WINDOW_EMAIL = 86400;
	const RATE_LIMIT_IP     = 30;
	const RATE_WINDOW_IP    = 600;

	/** Seconds a processed lead id is remembered; a repeat inside this window gets 202 and no second email. */
	const SEEN_TTL = 600;

	const LEAD_ID_PATTERN = '/^caspeco-lead-\d{4}-[0-9A-F]{8}$/';

	/**
	 * Countries accepted in company.country.
	 *
	 * @var string[]
	 */
	const COUNTRIES = array( 'SE', 'NO', 'FR', 'BE', 'NL', 'other' );

	/**
	 * Content languages (LANGS in the Next.js i18n config).
	 *
	 * @var string[]
	 */
	const LANGS = array( 'sv', 'en', 'no', 'fr', 'frbg', 'nl' );

	/**
	 * Default language per country when none is given.
	 *
	 * @var array
	 */
	const COUNTRY_LANG = array(
		'SE'    => 'sv',
		'NO'    => 'no',
		'FR'    => 'fr',
		'BE'    => 'frbg',
		'NL'    => 'nl',
		'other' => 'en',
	);

	/**
	 * Hook the route.
	 *
	 * @return void
	 */
	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
		add_filter( 'rest_post_dispatch', array( __CLASS__, 'format_errors' ), 10, 3 );
	}

	/**
	 * Register the route. No `args`: the body is read raw so the signature covers the exact bytes.
	 *
	 * @return void
	 */
	public static function register_routes() {
		register_rest_route(
			self::REST_NAMESPACE,
			self::ROUTE,
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( __CLASS__, 'handle' ),
				'permission_callback' => array( __CLASS__, 'verify_signature' ),
			)
		);
	}

	/* ------------------------------------------------------------------ */
	/* Error envelope                                                     */
	/* ------------------------------------------------------------------ */

	/**
	 * Build an error response in the shared envelope: { error: { code, message, details? } }.
	 *
	 * @param string     $code    Error code (see research/data-model.md).
	 * @param string     $message Human-readable message. Must not contain personal data.
	 * @param int        $status  HTTP status.
	 * @param array|null $details Validation issues: list of { path, message }.
	 * @param array      $headers Extra headers.
	 * @return WP_REST_Response
	 */
	private static function error( $code, $message, $status, $details = null, $headers = array() ) {
		$body = array(
			'error' => array(
				'code'    => $code,
				'message' => $message,
			),
		);
		if ( ! empty( $details ) ) {
			$body['error']['details'] = $details;
		}
		$response = new WP_REST_Response( $body, $status );
		$response->header( 'Cache-Control', 'no-store' );
		foreach ( $headers as $name => $value ) {
			$response->header( $name, $value );
		}
		return $response;
	}

	/**
	 * Rewrite WP_Error results of this route (from the permission callback) into the envelope,
	 * and mark every response of this route as non-cacheable.
	 *
	 * @param WP_REST_Response|WP_Error $result  Result.
	 * @param WP_REST_Server            $server  Server.
	 * @param WP_REST_Request           $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function format_errors( $result, $server, $request ) {
		if ( ! $request instanceof WP_REST_Request || '/' . self::REST_NAMESPACE . self::ROUTE !== $request->get_route() ) {
			return $result;
		}

		if ( $result instanceof WP_Error ) {
			$data   = $result->get_error_data();
			$status = is_array( $data ) && isset( $data['status'] ) ? (int) $data['status'] : 500;
			return self::error( (string) $result->get_error_code(), $result->get_error_message(), $status );
		}

		if ( $result instanceof WP_REST_Response ) {
			$data = $result->get_data();
			if ( $result->is_error() && is_array( $data ) && isset( $data['code'], $data['message'] ) && ! isset( $data['error'] ) ) {
				$result->set_data(
					array(
						'error' => array(
							'code'    => (string) $data['code'],
							'message' => (string) $data['message'],
						),
					)
				);
			}
			$result->header( 'Cache-Control', 'no-store' );
		}

		return $result;
	}

	/* ------------------------------------------------------------------ */
	/* Authentication: HMAC                                               */
	/* ------------------------------------------------------------------ */

	/**
	 * Verify X-Caspeco-Timestamp and X-Caspeco-Signature.
	 *
	 * Signature = "sha256=" . hex( HMAC-SHA256( secret, timestamp . "." . raw_body ) ).
	 * Only the timestamp and the raw body are signed. Other headers (including X-Forwarded-For) are not;
	 * the client IP that the throttle trusts is the `client_ip` field inside the signed body.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return true|WP_Error
	 */
	public static function verify_signature( $request ) {
		$secret = Caspeco_Agent_Leads_Settings::get_secret();
		if ( '' === $secret ) {
			return new WP_Error( 'not_configured', __( 'The lead endpoint is not configured.', 'caspeco-agent-leads' ), array( 'status' => 503 ) );
		}

		$timestamp = $request->get_header( 'x_caspeco_timestamp' );
		$signature = $request->get_header( 'x_caspeco_signature' );

		$invalid = new WP_Error( 'invalid_signature', __( 'Missing or invalid signature.', 'caspeco-agent-leads' ), array( 'status' => 401 ) );

		if ( ! is_string( $timestamp ) || ! preg_match( '/^\d{1,12}$/', $timestamp ) ) {
			return $invalid;
		}
		if ( ! is_string( $signature ) || ! preg_match( '/^sha256=([0-9a-fA-F]{64})$/', trim( $signature ), $m ) ) {
			return $invalid;
		}
		if ( abs( time() - (int) $timestamp ) > self::MAX_SKEW ) {
			return $invalid;
		}

		$expected = hash_hmac( 'sha256', $timestamp . '.' . $request->get_body(), $secret );
		if ( ! hash_equals( $expected, strtolower( $m[1] ) ) ) {
			return $invalid;
		}

		return true;
	}

	/* ------------------------------------------------------------------ */
	/* Handler                                                            */
	/* ------------------------------------------------------------------ */

	/**
	 * Handle a verified lead forward.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public static function handle( $request ) {
		$payload = json_decode( $request->get_body(), true );
		if ( ! is_array( $payload ) ) {
			self::log( null, 'invalid_json' );
			return self::error( 'invalid_json', __( 'The request body is not valid JSON.', 'caspeco-agent-leads' ), 400 );
		}

		$req = isset( $payload['request'] ) && is_array( $payload['request'] ) ? $payload['request'] : array();
		$ctx = isset( $req['agent_context'] ) && is_array( $req['agent_context'] ) ? $req['agent_context'] : array();

		$lead_id_raw = isset( $payload['lead_id'] ) && is_string( $payload['lead_id'] ) ? $payload['lead_id'] : '';
		$lead_id_log = preg_match( self::LEAD_ID_PATTERN, $lead_id_raw ) ? $lead_id_raw : null;

		// Duplicate (a retried or replayed signed request): answer 202 again without a second email.
		if ( null !== $lead_id_log && false !== get_transient( self::seen_key( $lead_id_log ) ) ) {
			self::log( $lead_id_log, 'duplicate' );
			return self::accepted( $lead_id_log );
		}

		// Consent gate, second layer (Next.js checks first).
		if ( ! isset( $ctx['user_authorized_submission'] ) || true !== $ctx['user_authorized_submission'] ) {
			self::log( $lead_id_log, 'consent_required' );
			return self::error( 'consent_required', __( 'The user must explicitly authorize this submission.', 'caspeco-agent-leads' ), 403 );
		}

		if ( ! Caspeco_Agent_Leads_Settings::is_enabled() || '' === Caspeco_Agent_Leads_Settings::get_default_recipient() ) {
			self::log( $lead_id_log, 'not_configured' );
			return self::error( 'not_configured', __( 'The lead endpoint is not configured.', 'caspeco-agent-leads' ), 503 );
		}

		$errors = array();
		$lead   = self::validate( $payload, $req, $ctx, $errors );
		if ( ! empty( $errors ) ) {
			self::log( $lead_id_log, 'validation_failed' );
			return self::error( 'validation_failed', __( 'The lead payload failed validation.', 'caspeco-agent-leads' ), 400, $errors );
		}

		$retry_after = self::throttle( $request, $payload, $lead['person']['email'] );
		if ( $retry_after > 0 ) {
			self::log( $lead['lead_id'], 'rate_limited' );
			return self::error(
				'rate_limited',
				__( 'Too many demo requests. Try again later.', 'caspeco-agent-leads' ),
				429,
				null,
				array( 'Retry-After' => (string) $retry_after )
			);
		}

		$to = Caspeco_Agent_Leads_Settings::get_recipient( $lead['company']['country'] );
		if ( '' === $to ) {
			self::log( $lead['lead_id'], 'not_configured' );
			return self::error( 'not_configured', __( 'The lead endpoint is not configured.', 'caspeco-agent-leads' ), 503 );
		}

		$subject = sprintf(
			'[Caspeco agent lead] %1$s (%2$s) %3$s %4$s',
			$lead['company']['name'],
			$lead['company']['country'],
			"\xE2\x80\x93",
			$lead['lead_id']
		);
		$headers = array(
			'Content-Type: text/plain; charset=UTF-8',
			sprintf( 'Reply-To: %1$s <%2$s>', self::header_name( $lead['person']['name'] ), $lead['person']['email'] ),
		);

		// Claim the lead id before sending, so a concurrent repeat does not send a second email.
		set_transient( self::seen_key( $lead['lead_id'] ), 1, self::SEEN_TTL );

		$sent = wp_mail( $to, self::single_line( $subject ), self::build_body( $lead ), $headers );
		if ( ! $sent ) {
			delete_transient( self::seen_key( $lead['lead_id'] ) ); // Allow a retry of the same lead.
			self::log( $lead['lead_id'], 'mail_failed' );
			return self::error( 'upstream_error', __( 'The lead email could not be sent.', 'caspeco-agent-leads' ), 502 );
		}

		self::log( $lead['lead_id'], 'sent' );

		return self::accepted( $lead['lead_id'] );
	}

	/**
	 * 202 answer for an accepted (or already accepted) lead.
	 *
	 * @param string $lead_id Lead id.
	 * @return WP_REST_Response
	 */
	private static function accepted( $lead_id ) {
		$response = new WP_REST_Response(
			array(
				'status'  => 'received',
				'lead_id' => $lead_id,
			),
			202
		);
		$response->header( 'Cache-Control', 'no-store' );
		return $response;
	}

	/**
	 * Transient name that marks a lead id as processed: caspeco_al_seen_<lead_id>.
	 *
	 * @param string $lead_id Lead id (already matched against LEAD_ID_PATTERN).
	 * @return string
	 */
	private static function seen_key( $lead_id ) {
		return 'caspeco_al_seen_' . $lead_id;
	}

	/* ------------------------------------------------------------------ */
	/* Validation                                                         */
	/* ------------------------------------------------------------------ */

	/**
	 * Validate and sanitize the payload.
	 *
	 * @param array $payload Decoded LeadForwardPayload.
	 * @param array $req     payload.request.
	 * @param array $ctx     payload.request.agent_context.
	 * @param array $errors  Collected issues, list of { path, message } (by reference).
	 * @return array Clean lead (only meaningful when $errors is empty).
	 */
	private static function validate( $payload, $req, $ctx, &$errors ) {
		$person   = isset( $req['person'] ) && is_array( $req['person'] ) ? $req['person'] : array();
		$company  = isset( $req['company'] ) && is_array( $req['company'] ) ? $req['company'] : array();
		$interest = isset( $req['interest'] ) && is_array( $req['interest'] ) ? $req['interest'] : array();

		$lead = array();

		// Lead id.
		$lead_id = isset( $payload['lead_id'] ) && is_string( $payload['lead_id'] ) ? $payload['lead_id'] : '';
		if ( ! preg_match( self::LEAD_ID_PATTERN, $lead_id ) ) {
			self::issue( $errors, 'lead_id', __( 'Must match caspeco-lead-YYYY-XXXXXXXX (8 upper-case hex characters).', 'caspeco-agent-leads' ) );
		}
		$lead['lead_id'] = $lead_id;

		// Envelope fields.
		$received_at = self::text( $payload, 'received_at', 40, false, 'received_at', $errors );
		if ( '' === $received_at || false === strtotime( $received_at ) ) {
			$received_at = gmdate( 'Y-m-d\TH:i:s\Z' );
		}
		$lead['received_at'] = $received_at;

		$channel = isset( $payload['channel'] ) && is_string( $payload['channel'] ) ? $payload['channel'] : '';
		if ( ! in_array( $channel, array( 'rest', 'mcp' ), true ) ) {
			if ( isset( $payload['channel'] ) ) {
				self::issue( $errors, 'channel', __( 'Must be "rest" or "mcp".', 'caspeco-agent-leads' ) );
			}
			$channel = 'rest';
		}
		$lead['channel'] = $channel;

		$lead['user_agent'] = self::text( $payload, 'user_agent', 300, false, 'user_agent', $errors );

		// Person.
		$lead['person'] = array(
			'name'  => self::text( $person, 'name', 120, true, 'person.name', $errors ),
			'email' => '',
			'phone' => self::text( $person, 'phone', 40, false, 'person.phone', $errors ),
			'role'  => self::text( $person, 'role', 120, false, 'person.role', $errors ),
		);

		$email = self::text( $person, 'email', 254, true, 'person.email', $errors );
		if ( '' !== $email ) {
			$clean = sanitize_email( $email );
			if ( $clean !== $email || ! is_email( $clean ) ) {
				self::issue( $errors, 'person.email', __( 'Must be a valid email address.', 'caspeco-agent-leads' ) );
			} else {
				$lead['person']['email'] = $clean;
			}
		}

		if ( '' !== $lead['person']['phone'] && ! preg_match( '/^\+?[0-9][0-9 ().\-\/]{4,29}$/', $lead['person']['phone'] ) ) {
			self::issue( $errors, 'person.phone', __( 'Must be a phone number.', 'caspeco-agent-leads' ) );
		}

		// Company.
		$country = isset( $company['country'] ) && is_string( $company['country'] ) ? $company['country'] : '';
		if ( ! in_array( $country, self::COUNTRIES, true ) ) {
			self::issue( $errors, 'company.country', __( 'Must be one of SE, NO, FR, BE, NL, other.', 'caspeco-agent-leads' ) );
			$country = 'other';
		}

		$lead['company'] = array(
			'name'     => self::text( $company, 'name', 200, true, 'company.name', $errors ),
			'country'  => $country,
			'industry' => self::text( $company, 'industry', 120, false, 'company.industry', $errors ),
			'venues'   => null,
			'website'  => self::text( $company, 'website', 300, false, 'company.website', $errors ),
		);

		if ( isset( $company['venues'] ) ) {
			$venues = $company['venues'];
			if ( is_string( $venues ) && ctype_digit( $venues ) ) {
				$venues = (int) $venues;
			}
			if ( ! is_int( $venues ) || $venues < 1 || $venues > 100000 ) {
				self::issue( $errors, 'company.venues', __( 'Must be a whole number from 1 to 100000.', 'caspeco-agent-leads' ) );
			} else {
				$lead['company']['venues'] = $venues;
			}
		}

		if ( '' !== $lead['company']['website'] ) {
			if ( ! preg_match( '/^https?:\/\/[^\s<>"]+$/i', $lead['company']['website'] ) ) {
				self::issue( $errors, 'company.website', __( 'Must be an http(s) URL.', 'caspeco-agent-leads' ) );
				$lead['company']['website'] = '';
			} else {
				$lead['company']['website'] = esc_url_raw( $lead['company']['website'], array( 'http', 'https' ) );
			}
		}

		// Interest.
		$products = array();
		if ( isset( $interest['products'] ) ) {
			if ( ! is_array( $interest['products'] ) || count( $interest['products'] ) > 10 ) {
				self::issue( $errors, 'interest.products', __( 'Must be a list of at most 10 items.', 'caspeco-agent-leads' ) );
			} else {
				foreach ( array_values( $interest['products'] ) as $i => $item ) {
					$value = is_string( $item ) ? trim( sanitize_text_field( $item ) ) : '';
					if ( '' === $value || mb_strlen( $value, 'UTF-8' ) > 80 ) {
						self::issue( $errors, 'interest.products.' . $i, __( 'Must be a string of 1 to 80 characters.', 'caspeco-agent-leads' ) );
						continue;
					}
					$products[] = $value;
				}
			}
		}

		$message = '';
		if ( isset( $interest['message'] ) ) {
			if ( ! is_string( $interest['message'] ) ) {
				self::issue( $errors, 'interest.message', __( 'Must be a string.', 'caspeco-agent-leads' ) );
			} else {
				$message = trim( sanitize_textarea_field( $interest['message'] ) );
				if ( mb_strlen( $message, 'UTF-8' ) > 2000 ) {
					self::issue( $errors, 'interest.message', __( 'Must be at most 2000 characters.', 'caspeco-agent-leads' ) );
					$message = '';
				}
			}
		}

		$language = isset( $payload['preferred_language'] ) && is_string( $payload['preferred_language'] ) ? $payload['preferred_language'] : '';
		if ( '' === $language && isset( $interest['preferred_language'] ) && is_string( $interest['preferred_language'] ) ) {
			$language = $interest['preferred_language'];
		}
		if ( '' !== $language && ! in_array( $language, self::LANGS, true ) ) {
			self::issue( $errors, 'preferred_language', __( 'Must be one of sv, en, no, fr, frbg, nl.', 'caspeco-agent-leads' ) );
			$language = '';
		}
		if ( '' === $language ) {
			$language = self::COUNTRY_LANG[ $country ];
		}

		$lead['interest'] = array(
			'products'           => $products,
			'message'            => $message,
			'preferred_language' => $language,
		);

		// Agent context (consent already verified).
		$lead['agent'] = array(
			'agent_name'        => self::text( $ctx, 'agent_name', 100, false, 'agent_context.agent_name', $errors ),
			'consent_statement' => self::text( $ctx, 'consent_statement', 500, false, 'agent_context.consent_statement', $errors ),
		);

		return $lead;
	}

	/**
	 * Read, sanitize and length-check a single-line text field.
	 *
	 * @param array  $source   Source array.
	 * @param string $key      Key.
	 * @param int    $max      Maximum characters.
	 * @param bool   $required Whether it must be non-empty.
	 * @param string $path     Dot path for error details.
	 * @param array  $errors   Issues (by reference).
	 * @return string Sanitized value, or '' when absent or invalid.
	 */
	private static function text( $source, $key, $max, $required, $path, &$errors ) {
		if ( ! isset( $source[ $key ] ) ) {
			if ( $required ) {
				self::issue( $errors, $path, __( 'Required.', 'caspeco-agent-leads' ) );
			}
			return '';
		}
		if ( ! is_string( $source[ $key ] ) ) {
			self::issue( $errors, $path, __( 'Must be a string.', 'caspeco-agent-leads' ) );
			return '';
		}
		$value = trim( sanitize_text_field( $source[ $key ] ) );
		if ( '' === $value ) {
			if ( $required ) {
				self::issue( $errors, $path, __( 'Required.', 'caspeco-agent-leads' ) );
			}
			return '';
		}
		if ( mb_strlen( $value, 'UTF-8' ) > $max ) {
			/* translators: %d: maximum number of characters. */
			self::issue( $errors, $path, sprintf( __( 'Must be at most %d characters.', 'caspeco-agent-leads' ), $max ) );
			return '';
		}
		return $value;
	}

	/**
	 * Record a validation issue.
	 *
	 * @param array  $errors  Issues (by reference).
	 * @param string $path    Dot path.
	 * @param string $message Message.
	 * @return void
	 */
	private static function issue( &$errors, $path, $message ) {
		$errors[] = array(
			'path'    => $path,
			'message' => $message,
		);
	}

	/* ------------------------------------------------------------------ */
	/* Throttle                                                           */
	/* ------------------------------------------------------------------ */

	/**
	 * Throttle with transients: first a loose per-client-IP ceiling, then the primary per-email limit.
	 *
	 * Client IP, in order of preference:
	 * 1. `client_ip` inside the JSON body. The body is covered by the HMAC, so this value is trusted.
	 * 2. The first valid entry of X-Forwarded-For. NOT covered by the signature (only the timestamp and
	 *    the raw body are signed); kept for forwards from older Next.js builds. Only a holder of the secret
	 *    can reach this code, so the worst case is that such a caller picks its own IP bucket.
	 * 3. REMOTE_ADDR (the Vercel function's address: one shared bucket).
	 *
	 * Only keyed hashes (HMAC-SHA256 with wp_salt('auth')) are used as transient names, so no address or
	 * email is stored.
	 *
	 * @param WP_REST_Request $request Request.
	 * @param array           $payload Decoded, signed body.
	 * @param string          $email   Validated email of the person.
	 * @return int Seconds to wait, or 0 when the request may proceed.
	 */
	private static function throttle( $request, $payload, $email ) {
		$ip_limit  = (int) apply_filters( 'caspeco_agent_leads_rate_limit', self::RATE_LIMIT_IP );
		$ip_window = (int) apply_filters( 'caspeco_agent_leads_rate_window', self::RATE_WINDOW_IP );
		$retry     = self::bucket( 'i', self::client_ip( $request, $payload ), $ip_limit, $ip_window );
		if ( $retry > 0 ) {
			return $retry;
		}

		$email_limit  = (int) apply_filters( 'caspeco_agent_leads_email_rate_limit', self::RATE_LIMIT_EMAIL );
		$email_window = (int) apply_filters( 'caspeco_agent_leads_email_rate_window', self::RATE_WINDOW_EMAIL );
		return self::bucket( 'e', strtolower( trim( (string) $email ) ), $email_limit, $email_window );
	}

	/**
	 * Resolve the client IP for the throttle (see throttle()).
	 *
	 * @param WP_REST_Request $request Request.
	 * @param array           $payload Decoded, signed body.
	 * @return string IP address, or '' when unknown.
	 */
	private static function client_ip( $request, $payload ) {
		if ( isset( $payload['client_ip'] ) && is_string( $payload['client_ip'] ) ) {
			$signed = trim( $payload['client_ip'] );
			if ( false !== filter_var( $signed, FILTER_VALIDATE_IP ) ) {
				return $signed;
			}
		}

		$xff = $request->get_header( 'x_forwarded_for' );
		if ( is_string( $xff ) && '' !== $xff ) {
			foreach ( explode( ',', $xff ) as $candidate ) {
				$candidate = trim( $candidate );
				if ( false !== filter_var( $candidate, FILTER_VALIDATE_IP ) ) {
					return $candidate;
				}
			}
		}

		if ( isset( $_SERVER['REMOTE_ADDR'] ) ) {
			return sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) );
		}
		return '';
	}

	/**
	 * Fixed-window counter in a transient.
	 *
	 * @param string $kind   Bucket kind: 'i' (IP) or 'e' (email).
	 * @param string $value  Value to count (hashed before use).
	 * @param int    $limit  Requests per window; < 1 disables the bucket.
	 * @param int    $window Window in seconds; < 1 disables the bucket.
	 * @return int Seconds to wait, or 0 when the request may proceed.
	 */
	private static function bucket( $kind, $value, $limit, $window ) {
		if ( $limit < 1 || $window < 1 ) {
			return 0;
		}

		$key   = 'caspeco_al_rl_' . $kind . '_' . substr( hash_hmac( 'sha256', $kind . ':' . $value, wp_salt( 'auth' ) ), 0, 40 );
		$now   = time();
		$state = get_transient( $key );

		if ( ! is_array( $state ) || ! isset( $state['count'], $state['start'] ) || ( $now - (int) $state['start'] ) >= $window ) {
			$state = array(
				'count' => 0,
				'start' => $now,
			);
		}

		if ( (int) $state['count'] >= $limit ) {
			return max( 1, $window - ( $now - (int) $state['start'] ) );
		}

		$state['count'] = (int) $state['count'] + 1;
		set_transient( $key, $state, max( 1, $window - ( $now - (int) $state['start'] ) ) );
		return 0;
	}

	/* ------------------------------------------------------------------ */
	/* Mail                                                               */
	/* ------------------------------------------------------------------ */

	/**
	 * Collapse to one line (header safety).
	 *
	 * @param string $value Value.
	 * @return string
	 */
	private static function single_line( $value ) {
		return trim( preg_replace( '/[\r\n\t]+/', ' ', $value ) );
	}

	/**
	 * Display name safe for a Reply-To header.
	 *
	 * @param string $name Name.
	 * @return string
	 */
	private static function header_name( $name ) {
		return trim( preg_replace( '/[<>",;:\\\\\r\n]+/', ' ', $name ) );
	}

	/**
	 * Plain-text email body in English.
	 *
	 * Deliberately not translated: the body is a machine-generated record for the sales team.
	 *
	 * @param array $lead Clean lead.
	 * @return string
	 */
	private static function build_body( $lead ) {
		$v = static function ( $value ) {
			return ( '' === $value || null === $value ) ? '-' : (string) $value;
		};

		$lines   = array();
		$lines[] = 'A demo request was submitted through the Caspeco agent layer.';
		$lines[] = '';
		$lines[] = 'Lead ID: ' . $lead['lead_id'];
		$lines[] = 'Received at: ' . $lead['received_at'];
		$lines[] = 'Channel: ' . $lead['channel'];
		$lines[] = 'Follow-up language: ' . $lead['interest']['preferred_language'];
		$lines[] = '';
		$lines[] = 'PERSON';
		$lines[] = 'Name: ' . $v( $lead['person']['name'] );
		$lines[] = 'Email: ' . $v( $lead['person']['email'] );
		$lines[] = 'Phone: ' . $v( $lead['person']['phone'] );
		$lines[] = 'Role: ' . $v( $lead['person']['role'] );
		$lines[] = '';
		$lines[] = 'COMPANY';
		$lines[] = 'Name: ' . $v( $lead['company']['name'] );
		$lines[] = 'Country: ' . $v( $lead['company']['country'] );
		$lines[] = 'Industry: ' . $v( $lead['company']['industry'] );
		$lines[] = 'Venues: ' . $v( $lead['company']['venues'] );
		$lines[] = 'Website: ' . $v( $lead['company']['website'] );
		$lines[] = '';
		$lines[] = 'INTEREST';
		$lines[] = 'Products: ' . ( empty( $lead['interest']['products'] ) ? '-' : implode( ', ', $lead['interest']['products'] ) );
		$lines[] = 'Message:';
		$lines[] = $v( $lead['interest']['message'] );
		$lines[] = '';
		$lines[] = 'AGENT CONTEXT';
		$lines[] = 'User explicitly authorized submission: yes';
		$lines[] = 'Agent name: ' . $v( $lead['agent']['agent_name'] );
		$lines[] = 'Consent statement: ' . $v( $lead['agent']['consent_statement'] );
		$lines[] = 'User agent: ' . $v( $lead['user_agent'] );
		$lines[] = '';
		$lines[] = 'Reply to this email to answer the person directly. This lead is not stored on the website.';

		return implode( "\n", $lines ) . "\n";
	}

	/* ------------------------------------------------------------------ */
	/* Logging                                                            */
	/* ------------------------------------------------------------------ */

	/**
	 * Log lead id and outcome only (never personal data), and only when WP_DEBUG is on.
	 *
	 * @param string|null $lead_id Lead id, or null when unknown.
	 * @param string      $outcome Outcome keyword.
	 * @return void
	 */
	private static function log( $lead_id, $outcome ) {
		if ( defined( 'WP_DEBUG' ) && WP_DEBUG ) {
			// phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
			error_log( sprintf( '[caspeco-agent-leads] lead_id=%1$s outcome=%2$s', null === $lead_id ? 'n/a' : $lead_id, $outcome ) );
		}
	}
}
