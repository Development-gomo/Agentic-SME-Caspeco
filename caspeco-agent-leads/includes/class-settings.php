<?php
/**
 * Settings page (Settings > Caspeco Agent Leads) and option accessors.
 *
 * @package Caspeco_Agent_Leads
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Admin settings and configuration helpers.
 */
final class Caspeco_Agent_Leads_Settings {

	const PAGE_SLUG    = 'caspeco-agent-leads';
	const GROUP        = 'caspeco_agent_leads_group';
	const ROTATE_ACT   = 'caspeco_agent_leads_rotate_secret';
	const TEST_ACT     = 'caspeco_agent_leads_test_email';
	const SECRET_CONST = 'CASPECO_AGENT_LEADS_SECRET';

	/**
	 * Markets that can have their own recipient.
	 *
	 * @var string[]
	 */
	const COUNTRIES = array( 'SE', 'NO', 'FR', 'BE', 'NL' );

	/**
	 * Hook everything up.
	 *
	 * @return void
	 */
	public static function init() {
		add_action( 'admin_init', array( __CLASS__, 'maybe_migrate_secret' ), 5 );
		add_action( 'admin_menu', array( __CLASS__, 'add_menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'register' ) );
		add_action( 'admin_notices', array( __CLASS__, 'misconfigured_notice' ) );
		add_action( 'admin_post_' . self::ROTATE_ACT, array( __CLASS__, 'handle_rotate_secret' ) );
		add_action( 'admin_post_' . self::TEST_ACT, array( __CLASS__, 'handle_test_email' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( CASPECO_AGENT_LEADS_FILE ), array( __CLASS__, 'action_links' ) );
	}

	/* ------------------------------------------------------------------ */
	/* Accessors                                                          */
	/* ------------------------------------------------------------------ */

	/**
	 * Default option values. There is deliberately no default recipient.
	 *
	 * The shared secret is NOT part of this array: it lives in its own option
	 * (CASPECO_AGENT_LEADS_SECRET_OPTION), so the Settings API sanitize callback of this array can never
	 * overwrite it (that was the 1.0.0 rotation bug).
	 *
	 * @return array
	 */
	public static function defaults() {
		return array(
			'enabled'           => 0,
			'recipient_default' => '',
			'recipients'        => array_fill_keys( self::COUNTRIES, '' ),
		);
	}

	/**
	 * Move a secret stored by version 1.0.0 inside the settings array into its own option.
	 *
	 * Runs on activation, on admin_init and lazily from get_secret(). Safe to call repeatedly. An
	 * existing value in the new option always wins. The legacy key is removed from the array once the
	 * new option holds a value (or when there was nothing to move).
	 *
	 * @return void
	 */
	public static function maybe_migrate_secret() {
		static $done = false;
		if ( $done ) {
			return;
		}
		$done = true;

		$stored = get_option( CASPECO_AGENT_LEADS_OPTION, array() );
		if ( ! is_array( $stored ) || ! array_key_exists( 'secret', $stored ) ) {
			return;
		}

		$legacy  = is_string( $stored['secret'] ) ? $stored['secret'] : '';
		$current = get_option( CASPECO_AGENT_LEADS_SECRET_OPTION, '' );
		if ( '' !== $legacy && ( ! is_string( $current ) || '' === $current ) ) {
			self::write_secret_option( $legacy );
		}

		$now = get_option( CASPECO_AGENT_LEADS_SECRET_OPTION, '' );
		if ( '' !== $legacy && ( ! is_string( $now ) || '' === $now ) ) {
			return; // Keep the legacy copy until the move succeeds.
		}

		unset( $stored['secret'] );
		// This is a key removal, not a form submission: skip the Settings API sanitize callback, which
		// would otherwise re-validate the array and could add admin notices.
		$filter = 'sanitize_option_' . CASPECO_AGENT_LEADS_OPTION;
		$had    = has_filter( $filter, array( __CLASS__, 'sanitize' ) );
		if ( false !== $had ) {
			remove_filter( $filter, array( __CLASS__, 'sanitize' ), $had );
		}
		update_option( CASPECO_AGENT_LEADS_OPTION, $stored, false );
		if ( false !== $had ) {
			add_filter( $filter, array( __CLASS__, 'sanitize' ), $had );
		}
	}

	/**
	 * Current options merged over the defaults.
	 *
	 * @return array
	 */
	public static function get_options() {
		$stored = get_option( CASPECO_AGENT_LEADS_OPTION, array() );
		$stored = is_array( $stored ) ? $stored : array();
		$opts   = array_merge( self::defaults(), $stored );

		$recipients         = isset( $stored['recipients'] ) && is_array( $stored['recipients'] ) ? $stored['recipients'] : array();
		$opts['recipients'] = array_merge( array_fill_keys( self::COUNTRIES, '' ), $recipients );

		return $opts;
	}

	/**
	 * Is receiving switched on?
	 *
	 * @return bool
	 */
	public static function is_enabled() {
		$opts = self::get_options();
		return ! empty( $opts['enabled'] );
	}

	/**
	 * Is the secret defined by the wp-config.php constant?
	 *
	 * @return bool
	 */
	public static function secret_is_constant() {
		return defined( self::SECRET_CONST ) && is_string( constant( self::SECRET_CONST ) ) && '' !== constant( self::SECRET_CONST );
	}

	/**
	 * The shared HMAC secret. The wp-config.php constant wins over the stored option
	 * (CASPECO_AGENT_LEADS_SECRET_OPTION, autoload off).
	 *
	 * @return string Empty string when none is set.
	 */
	public static function get_secret() {
		if ( self::secret_is_constant() ) {
			return (string) constant( self::SECRET_CONST );
		}
		self::maybe_migrate_secret();
		$secret = get_option( CASPECO_AGENT_LEADS_SECRET_OPTION, '' );
		return is_string( $secret ) ? $secret : '';
	}

	/**
	 * Write the secret option (autoload off), creating it when missing.
	 *
	 * @param string $secret Secret.
	 * @return void
	 */
	private static function write_secret_option( $secret ) {
		if ( false === get_option( CASPECO_AGENT_LEADS_SECRET_OPTION, false ) ) {
			add_option( CASPECO_AGENT_LEADS_SECRET_OPTION, $secret, '', false );
		} else {
			update_option( CASPECO_AGENT_LEADS_SECRET_OPTION, $secret, false );
		}
	}

	/**
	 * Store a new secret and confirm it by reading it back from the database.
	 *
	 * @param string $secret New secret.
	 * @return bool True when the stored value matches.
	 */
	private static function store_secret( $secret ) {
		self::write_secret_option( $secret );
		wp_cache_delete( CASPECO_AGENT_LEADS_SECRET_OPTION, 'options' );
		$stored = get_option( CASPECO_AGENT_LEADS_SECRET_OPTION, '' );
		return is_string( $stored ) && hash_equals( $secret, $stored );
	}

	/**
	 * Default recipient, or an empty string if unset or invalid.
	 *
	 * @return string
	 */
	public static function get_default_recipient() {
		$opts  = self::get_options();
		$email = is_string( $opts['recipient_default'] ) ? $opts['recipient_default'] : '';
		return is_email( $email ) ? $email : '';
	}

	/**
	 * Recipient for a country: the per-country override, else the default.
	 *
	 * @param string $country SE, NO, FR, BE, NL or other.
	 * @return string Empty string when nothing usable is configured.
	 */
	public static function get_recipient( $country ) {
		$opts = self::get_options();
		if ( isset( $opts['recipients'][ $country ] ) && is_string( $opts['recipients'][ $country ] ) && is_email( $opts['recipients'][ $country ] ) ) {
			return $opts['recipients'][ $country ];
		}
		return self::get_default_recipient();
	}

	/**
	 * Human-readable list of what is missing while the plugin is enabled.
	 *
	 * @return string[]
	 */
	public static function get_problems() {
		$problems = array();
		if ( '' === self::get_default_recipient() ) {
			$problems[] = __( 'No valid default recipient email is set.', 'caspeco-agent-leads' );
		}
		$secret = self::get_secret();
		if ( '' === $secret ) {
			$problems[] = __( 'No shared secret is set. Generate one or define CASPECO_AGENT_LEADS_SECRET in wp-config.php.', 'caspeco-agent-leads' );
		} elseif ( strlen( $secret ) < 32 ) {
			$problems[] = __( 'The shared secret is shorter than 32 characters.', 'caspeco-agent-leads' );
		}
		return $problems;
	}

	/* ------------------------------------------------------------------ */
	/* Menu and Settings API                                              */
	/* ------------------------------------------------------------------ */

	/**
	 * Add the page under Settings.
	 *
	 * @return void
	 */
	public static function add_menu() {
		add_options_page(
			__( 'Caspeco Agent Leads', 'caspeco-agent-leads' ),
			__( 'Caspeco Agent Leads', 'caspeco-agent-leads' ),
			'manage_options',
			self::PAGE_SLUG,
			array( __CLASS__, 'render_page' )
		);
	}

	/**
	 * Add a Settings link on the plugins screen.
	 *
	 * @param string[] $links Existing links.
	 * @return string[]
	 */
	public static function action_links( $links ) {
		$url = admin_url( 'options-general.php?page=' . self::PAGE_SLUG );
		array_unshift( $links, '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Settings', 'caspeco-agent-leads' ) . '</a>' );
		return $links;
	}

	/**
	 * Register setting, section and fields.
	 *
	 * @return void
	 */
	public static function register() {
		register_setting(
			self::GROUP,
			CASPECO_AGENT_LEADS_OPTION,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( __CLASS__, 'sanitize' ),
				'default'           => self::defaults(),
				'show_in_rest'      => false,
			)
		);

		add_settings_section( 'caspeco_agent_leads_main', __( 'Lead delivery', 'caspeco-agent-leads' ), array( __CLASS__, 'render_section' ), self::PAGE_SLUG );

		add_settings_field( 'enabled', __( 'Enable', 'caspeco-agent-leads' ), array( __CLASS__, 'field_enabled' ), self::PAGE_SLUG, 'caspeco_agent_leads_main' );
		add_settings_field( 'recipient_default', __( 'Default recipient', 'caspeco-agent-leads' ), array( __CLASS__, 'field_default_recipient' ), self::PAGE_SLUG, 'caspeco_agent_leads_main', array( 'label_for' => 'caspeco-recipient-default' ) );
		add_settings_field( 'recipients', __( 'Recipients per country', 'caspeco-agent-leads' ), array( __CLASS__, 'field_country_recipients' ), self::PAGE_SLUG, 'caspeco_agent_leads_main' );
		add_settings_field( 'secret', __( 'Shared secret', 'caspeco-agent-leads' ), array( __CLASS__, 'field_secret' ), self::PAGE_SLUG, 'caspeco_agent_leads_main' );
	}

	/**
	 * Sanitize the submitted options. The secret is not part of this option (see defaults()).
	 *
	 * @param mixed $input Submitted values (already unslashed by options.php).
	 * @return array
	 */
	public static function sanitize( $input ) {
		$input = is_array( $input ) ? $input : array();
		$out   = self::defaults();

		$raw_default = isset( $input['recipient_default'] ) && is_string( $input['recipient_default'] ) ? trim( $input['recipient_default'] ) : '';
		$default     = sanitize_email( $raw_default );
		if ( '' !== $raw_default && ! is_email( $default ) ) {
			add_settings_error( CASPECO_AGENT_LEADS_OPTION, 'bad_default', __( 'The default recipient is not a valid email address and was not saved.', 'caspeco-agent-leads' ) );
			$default = '';
		}
		$out['recipient_default'] = $default;

		$raw_recipients = isset( $input['recipients'] ) && is_array( $input['recipients'] ) ? $input['recipients'] : array();
		foreach ( self::COUNTRIES as $country ) {
			$raw = isset( $raw_recipients[ $country ] ) && is_string( $raw_recipients[ $country ] ) ? trim( $raw_recipients[ $country ] ) : '';
			$val = sanitize_email( $raw );
			if ( '' !== $raw && ! is_email( $val ) ) {
				/* translators: %s: country code, for example SE. */
				add_settings_error( CASPECO_AGENT_LEADS_OPTION, 'bad_' . $country, sprintf( __( 'The %s recipient is not a valid email address and was not saved.', 'caspeco-agent-leads' ), $country ) );
				$val = '';
			}
			$out['recipients'][ $country ] = $val;
		}

		$out['enabled'] = empty( $input['enabled'] ) ? 0 : 1;
		if ( $out['enabled'] && '' === $out['recipient_default'] ) {
			$out['enabled'] = 0;
			add_settings_error( CASPECO_AGENT_LEADS_OPTION, 'needs_recipient', __( 'A default recipient is required to enable the endpoint. It stays disabled.', 'caspeco-agent-leads' ) );
		}

		return $out;
	}

	/* ------------------------------------------------------------------ */
	/* Rendering                                                          */
	/* ------------------------------------------------------------------ */

	/**
	 * Section intro.
	 *
	 * @return void
	 */
	public static function render_section() {
		echo '<p>' . esc_html__( 'The endpoint stays switched off until you enable it and set a default recipient. Lead data is only emailed; it is never stored in WordPress.', 'caspeco-agent-leads' ) . '</p>';
		echo '<p>' . esc_html__( 'Endpoint URL (set this as AGENT_LEADS_WP_ENDPOINT in the Next.js project):', 'caspeco-agent-leads' ) . '<br><code>' . esc_html( rest_url( Caspeco_Agent_Leads_Rest::REST_NAMESPACE . Caspeco_Agent_Leads_Rest::ROUTE ) ) . '</code></p>';
	}

	/**
	 * Enable checkbox.
	 *
	 * @return void
	 */
	public static function field_enabled() {
		$opts = self::get_options();
		printf(
			'<label><input type="checkbox" name="%1$s[enabled]" value="1" %2$s> %3$s</label>',
			esc_attr( CASPECO_AGENT_LEADS_OPTION ),
			checked( ! empty( $opts['enabled'] ), true, false ),
			esc_html__( 'Accept demo requests from the Caspeco agent layer', 'caspeco-agent-leads' )
		);
	}

	/**
	 * Default recipient input.
	 *
	 * @return void
	 */
	public static function field_default_recipient() {
		$opts = self::get_options();
		printf(
			'<input type="email" class="regular-text" id="caspeco-recipient-default" name="%1$s[recipient_default]" value="%2$s" autocomplete="off">',
			esc_attr( CASPECO_AGENT_LEADS_OPTION ),
			esc_attr( (string) $opts['recipient_default'] )
		);
		echo '<p class="description">' . esc_html__( 'Required to enable. There is no built-in default address.', 'caspeco-agent-leads' ) . '</p>';
	}

	/**
	 * Per-country recipient inputs.
	 *
	 * @return void
	 */
	public static function field_country_recipients() {
		$opts = self::get_options();
		echo '<table class="caspeco-recipients">';
		foreach ( self::COUNTRIES as $country ) {
			printf(
				'<tr><td><label for="caspeco-recipient-%1$s">%2$s</label></td><td><input type="email" class="regular-text" id="caspeco-recipient-%1$s" name="%3$s[recipients][%2$s]" value="%4$s" autocomplete="off"></td></tr>',
				esc_attr( strtolower( $country ) ),
				esc_html( $country ),
				esc_attr( CASPECO_AGENT_LEADS_OPTION ),
				esc_attr( (string) $opts['recipients'][ $country ] )
			);
		}
		echo '</table>';
		echo '<p class="description">' . esc_html__( 'Optional. Leads from a company in that country go to this address instead of the default. Other countries use the default.', 'caspeco-agent-leads' ) . '</p>';
	}

	/**
	 * Masked secret display. Rotation is a separate form below the main form.
	 *
	 * @return void
	 */
	public static function field_secret() {
		if ( self::secret_is_constant() ) {
			echo '<input type="text" class="regular-text" value="' . esc_attr( self::mask( self::get_secret() ) ) . '" disabled readonly>';
			echo '<p class="description">' . esc_html__( 'Defined by CASPECO_AGENT_LEADS_SECRET in wp-config.php. Change it there.', 'caspeco-agent-leads' ) . '</p>';
			return;
		}
		$secret = self::get_secret();
		if ( '' === $secret ) {
			echo '<p><em>' . esc_html__( 'No secret yet. Use "Generate / rotate secret" below.', 'caspeco-agent-leads' ) . '</em></p>';
		} else {
			echo '<input type="text" class="regular-text" value="' . esc_attr( self::mask( $secret ) ) . '" disabled readonly>';
		}
		echo '<p class="description">' . esc_html__( 'Copy the same value into AGENT_LEADS_HMAC_SECRET in the Next.js project. Rotating the secret breaks the connection until both sides match.', 'caspeco-agent-leads' ) . '</p>';
	}

	/**
	 * Mask a secret, keeping only the last four characters.
	 *
	 * @param string $secret Secret.
	 * @return string
	 */
	private static function mask( $secret ) {
		return str_repeat( "\xE2\x80\xA2", 12 ) . substr( $secret, -4 );
	}

	/**
	 * Render the settings page.
	 *
	 * @return void
	 */
	public static function render_page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		echo '<div class="wrap"><h1>' . esc_html( get_admin_page_title() ) . '</h1>';
		self::render_flash();

		echo '<form method="post" action="options.php">';
		settings_fields( self::GROUP );
		do_settings_sections( self::PAGE_SLUG );
		submit_button();
		echo '</form>';

		echo '<hr><h2>' . esc_html__( 'Tools', 'caspeco-agent-leads' ) . '</h2>';

		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline-block;margin-right:12px">';
		echo '<input type="hidden" name="action" value="' . esc_attr( self::ROTATE_ACT ) . '">';
		wp_nonce_field( self::ROTATE_ACT );
		submit_button(
			__( 'Generate / rotate secret', 'caspeco-agent-leads' ),
			'secondary',
			'submit',
			false,
			self::secret_is_constant() ? array( 'disabled' => 'disabled' ) : array()
		);
		echo '</form>';

		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline-block">';
		echo '<input type="hidden" name="action" value="' . esc_attr( self::TEST_ACT ) . '">';
		wp_nonce_field( self::TEST_ACT );
		submit_button( __( 'Send test email', 'caspeco-agent-leads' ), 'secondary', 'submit', false );
		echo '</form>';
		echo '<p class="description">' . esc_html__( 'The test email goes to the default recipient and contains no lead data.', 'caspeco-agent-leads' ) . '</p>';
		echo '</div>';
	}

	/**
	 * Notices after rotate / test actions. A newly generated secret is shown once.
	 *
	 * @return void
	 */
	private static function render_flash() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$msg = isset( $_GET['caspeco_msg'] ) ? sanitize_key( wp_unslash( $_GET['caspeco_msg'] ) ) : '';

		$map = array(
			'test_sent'        => array( 'success', __( 'Test email sent. Check the recipient inbox.', 'caspeco-agent-leads' ) ),
			'test_failed'      => array( 'error', __( 'WordPress could not send the test email. Check your mail configuration (SMTP plugin, host settings).', 'caspeco-agent-leads' ) ),
			'test_norecipient' => array( 'error', __( 'Set and save a valid default recipient first.', 'caspeco-agent-leads' ) ),
			'secret_constant'  => array( 'error', __( 'The secret is defined in wp-config.php and cannot be changed here.', 'caspeco-agent-leads' ) ),
			'secret_failed'    => array( 'error', __( 'The new secret could not be saved: the stored value does not match. The previous secret may still be in use. Check the database and any object cache, or define CASPECO_AGENT_LEADS_SECRET in wp-config.php.', 'caspeco-agent-leads' ) ),
		);
		if ( isset( $map[ $msg ] ) ) {
			printf( '<div class="notice notice-%1$s is-dismissible"><p>%2$s</p></div>', esc_attr( $map[ $msg ][0] ), esc_html( $map[ $msg ][1] ) );
		}

		if ( 'secret_rotated' === $msg ) {
			$key = 'caspeco_al_newsecret_' . get_current_user_id();
			$new = get_transient( $key );
			delete_transient( $key );
			if ( is_string( $new ) && '' !== $new ) {
				echo '<div class="notice notice-warning"><p><strong>' . esc_html__( 'New shared secret. Copy it now into AGENT_LEADS_HMAC_SECRET; it will not be shown again:', 'caspeco-agent-leads' ) . '</strong></p><p><code>' . esc_html( $new ) . '</code></p></div>';
			} else {
				echo '<div class="notice notice-info"><p>' . esc_html__( 'Secret rotated. The value was already shown once; rotate again to get a new one.', 'caspeco-agent-leads' ) . '</p></div>';
			}
		}
	}

	/**
	 * Warn administrators when the endpoint is enabled but cannot work.
	 *
	 * @return void
	 */
	public static function misconfigured_notice() {
		if ( ! current_user_can( 'manage_options' ) || ! self::is_enabled() ) {
			return;
		}
		$problems = self::get_problems();
		if ( empty( $problems ) ) {
			return;
		}
		$url = admin_url( 'options-general.php?page=' . self::PAGE_SLUG );
		echo '<div class="notice notice-warning"><p><strong>' . esc_html__( 'Caspeco Agent Leads is enabled but not fully configured.', 'caspeco-agent-leads' ) . '</strong> ';
		echo esc_html( implode( ' ', $problems ) );
		echo ' <a href="' . esc_url( $url ) . '">' . esc_html__( 'Open settings', 'caspeco-agent-leads' ) . '</a></p></div>';
	}

	/* ------------------------------------------------------------------ */
	/* Actions                                                            */
	/* ------------------------------------------------------------------ */

	/**
	 * Redirect back to the settings page with a flash code.
	 *
	 * @param string $code Flash code.
	 * @return void
	 */
	private static function back( $code ) {
		wp_safe_redirect( add_query_arg( 'caspeco_msg', $code, admin_url( 'options-general.php?page=' . self::PAGE_SLUG ) ) );
		exit;
	}

	/**
	 * Generate or rotate the secret. It is stored in its own option and read back; on a mismatch an
	 * error notice is shown and the new value is not displayed.
	 *
	 * @return void
	 */
	public static function handle_rotate_secret() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'caspeco-agent-leads' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( self::ROTATE_ACT );

		if ( self::secret_is_constant() ) {
			self::back( 'secret_constant' );
		}

		self::maybe_migrate_secret();

		$secret = bin2hex( random_bytes( 32 ) );
		if ( ! self::store_secret( $secret ) ) {
			self::back( 'secret_failed' );
		}
		set_transient( 'caspeco_al_newsecret_' . get_current_user_id(), $secret, 120 );

		self::back( 'secret_rotated' );
	}

	/**
	 * Send a test email to the default recipient.
	 *
	 * @return void
	 */
	public static function handle_test_email() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'caspeco-agent-leads' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( self::TEST_ACT );

		$to = self::get_default_recipient();
		if ( '' === $to ) {
			self::back( 'test_norecipient' );
		}

		$subject = '[Caspeco agent lead] TEST - ' . wp_parse_url( home_url(), PHP_URL_HOST );
		$body    = "This is a test email from the Caspeco Agent Leads plugin.\n\nIf you can read this, lead emails can be delivered to this address.\nNo lead data is included.\n";

		$sent = wp_mail( $to, $subject, $body, array( 'Content-Type: text/plain; charset=UTF-8' ) );
		self::back( $sent ? 'test_sent' : 'test_failed' );
	}
}
