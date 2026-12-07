<?php
/**
 * Uninstall: remove the plugin options (settings and shared secret) and all caspeco_al_ transients
 * (rate limits, duplicate-lead markers, the one-time secret notice).
 *
 * @package Caspeco_Agent_Leads
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'caspeco_agent_leads_settings' );
delete_option( 'caspeco_agent_leads_secret' );

global $wpdb;
// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
$wpdb->query(
	$wpdb->prepare(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s",
		$wpdb->esc_like( '_transient_caspeco_al_' ) . '%',
		$wpdb->esc_like( '_transient_timeout_caspeco_al_' ) . '%',
		$wpdb->esc_like( '_site_transient_caspeco_al_' ) . '%',
		$wpdb->esc_like( '_site_transient_timeout_caspeco_al_' ) . '%'
	)
);
