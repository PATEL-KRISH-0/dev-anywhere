'use strict';

const vscode = require('vscode');
const ProfileManager = require('./src/profileManager');
const { ProfilePanel } = require('./src/profilePanel');

/** @type {ProfileManager} */
let profileManager;

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    profileManager = new ProfileManager(context);

    // ── Open Dashboard Command ─────────────────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('devAnywhere.openDashboard', () => {
            ProfilePanel.createOrShow(context, profileManager);
        })
    );

    // ── Auto-open panel on first install ──────────────────────────────────
    const hasOpened = context.globalState.get('devAnywhere.hasOpened');
    if (!hasOpened) {
        ProfilePanel.createOrShow(context, profileManager);
        context.globalState.update('devAnywhere.hasOpened', true);
    }
}

function deactivate() {}

module.exports = { activate, deactivate };
