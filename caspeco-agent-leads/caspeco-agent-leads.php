<?php
/**
 * Plugin Name:       Caspeco Agent Leads
 * Description:       Receives demo requests that the Caspeco agent layer (Next.js REST API and MCP server) forwards over an HMAC-signed HTTPS call, and emails them to a configured recipient. Stores nothing in the database.
 * Version:           1.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            GO MO Group
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       caspeco-agent-leads
 *
 * @package Caspeco_Agent_Leads
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'CASPECO_AGENT_LEADS_VERSION', '1.1.0' );
define( 'CASPECO_AGENT_LEADS_FILE', __FILE__ );
define( 'CASPECO_AGENT_LEADS_DIR', plugin_dir_path( __FILE__ ) );
/** Name of the settings options row (autoload off): enabled flag and recipients. */
define( 'CASPECO_AGENT_LEADS_OPTION', 'caspeco_agent_leads_settings' );
/** Name of the shared-secret options row (autoload off). Kept apart from the settings array since 1.1.0. */
define( 'CASPECO_AGENT_LEADS_SECRET_OPTION', 'caspeco_agent_leads_secret' );

require_once CASPECO_AGENT_LEADS_DIR . 'includes/class-settings.php';
require_once CASPECO_AGENT_LEADS_DIR . 'includes/class-rest.php';

/**
 * Activation: options only, no database tables. Never overwrites existing settings or the secret.
 * Moves a secret stored by 1.0.0 inside the settings array into its own option.
 *
 * @return void
 */
function caspeco_agent_leads_activate() {
	add_option( CASPECO_AGENT_LEADS_OPTION, Caspeco_Agent_Leads_Settings::defaults(), '', false );
	Caspeco_Agent_Leads_Settings::maybe_migrate_secret();
}
register_activation_hook( CASPECO_AGENT_LEADS_FILE, 'caspeco_agent_leads_activate' );

/**
 * Bootstrap.
 *
 * @return void
 */
function caspeco_agent_leads_init() {
	Caspeco_Agent_Leads_Settings::init();
	Caspeco_Agent_Leads_Rest::init();
}
add_action( 'plugins_loaded', 'caspeco_agent_leads_init' );
