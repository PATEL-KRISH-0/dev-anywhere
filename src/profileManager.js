'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const urlModule = require('url');

class ProfileManager {
    constructor(context) {
        this.context = context;
        this.bundledProfilePath = path.join(context.extensionPath, 'assets', 'work.code-profile');
    }

    /**
     * Get the current active workspace path.
     * @returns {string|null}
     */
    getWorkspaceFolder() {
        const folders = vscode.workspace.workspaceFolders;
        if (folders && folders.length > 0) {
            return folders[0].uri.fsPath;
        }
        return null;
    }

    /**
     * Get the path to the workspace's portable_profile folder.
     * @returns {string|null}
     */
    getTempDir() {
        const ws = this.getWorkspaceFolder();
        if (!ws) return null;
        return path.join(ws, 'portable_profile');
    }

    /**
     * Copies the bundled main.code-profile into the workspace's portable_profile folder.
     * @param {(msg: string) => void} onLog
     */
    async downloadBundledProfile(onLog = () => {}) {
        const tempDir = this.getTempDir();
        if (!tempDir) {
            onLog('❌ Error: No workspace folder is open. Please open a folder/workspace first.');
            return { error: 'No workspace open' };
        }

        try {
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
                onLog('📁 Created directory: workspace/portable_profile');
            }

            const destPath = path.join(tempDir, 'work.code-profile');
            onLog('📦 Copying bundled profile...');
            fs.copyFileSync(this.bundledProfilePath, destPath);
            
            const stats = fs.statSync(destPath);
            onLog(`✅ Copied profile to workspace/portable_profile/work.code-profile (${(stats.size / 1024).toFixed(1)} KB)`);
            return { success: true, fileName: 'work.code-profile' };
        } catch (err) {
            onLog(`❌ Failed to copy profile: ${err.message}`);
            return { error: err.message };
        }
    }

    /**
     * Downloads a custom profile from a URL into the workspace's portable_profile folder.
     * @param {string} urlStr
     * @param {string} rawFileName
     * @param {(msg: string) => void} onLog
     */
    async downloadRemoteProfile(urlStr, rawFileName, onLog = () => {}) {
        const tempDir = this.getTempDir();
        if (!tempDir) {
            onLog('❌ Error: No workspace folder is open. Please open a folder/workspace first.');
            return { error: 'No workspace open' };
        }

        let fileName = (rawFileName || 'custom').trim();
        // Sanitize filename to prevent directory traversal
        fileName = fileName.replace(/[^a-zA-Z0-9_.-]/g, '_');
        if (!fileName.endsWith('.code-profile') && !fileName.endsWith('.json')) {
            fileName += '.code-profile';
        }

        try {
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
                onLog('📁 Created directory: workspace/portable_profile');
            }

            const destPath = path.join(tempDir, fileName);
            onLog(`🌐 Initiating download from: ${urlStr}`);
            onLog(`   Saving to: workspace/portable_profile/${fileName}...`);

            await this._downloadFile(urlStr, destPath, onLog);

            const stats = fs.statSync(destPath);
            onLog(`✅ Download complete: workspace/portable_profile/${fileName} (${(stats.size / 1024).toFixed(1)} KB)`);
            return { success: true, fileName };
        } catch (err) {
            onLog(`❌ Download failed: ${err.message}`);
            return { error: err.message };
        }
    }

    /**
     * List all profile files currently inside the workspace's portable_profile folder.
     * @returns {Array<{name: string, size: string, mtime: string, path: string}>}
     */
    listProfiles() {
        const tempDir = this.getTempDir();
        if (!tempDir || !fs.existsSync(tempDir)) {
            return [];
        }

        try {
            const files = fs.readdirSync(tempDir);
            return files
                .filter(file => file.endsWith('.code-profile') || file.endsWith('.json'))
                .map(file => {
                    const filePath = path.join(tempDir, file);
                    const stats = fs.statSync(filePath);
                    return {
                        name: file,
                        size: `${(stats.size / 1024).toFixed(1)} KB`,
                        mtime: stats.mtime.toLocaleString(),
                        path: filePath
                    };
                });
        } catch (err) {
            console.error('Failed to read profiles directory', err);
            return [];
        }
    }

    /**
     * Permanently deletes a profile file from portable_profile, and deletes the directory if it becomes empty.
     * @param {string} fileName
     * @param {(msg: string) => void} onLog
     */
    async deleteProfile(fileName, onLog = () => {}) {
        const tempDir = this.getTempDir();
        if (!tempDir) {
            onLog('❌ Error: No workspace open.');
            return { error: 'No workspace open' };
        }

        const filePath = path.join(tempDir, fileName);
        
        // Safety check to ensure the file path is inside portable_profile directory
        const relative = path.relative(tempDir, filePath);
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
            onLog('❌ Error: Security violation. Access denied.');
            return { error: 'Access denied' };
        }

        try {
            if (fs.existsSync(filePath)) {
                onLog(`🗑️ Permanently deleting: workspace/portable_profile/${fileName}...`);
                // fs.unlinkSync deletes the file permanently without moving to Recycle Bin/Trash
                fs.unlinkSync(filePath);
                onLog(`   Wiped file permanently (bypassed trash).`);
            } else {
                onLog(`⚠️ File not found: ${fileName}`);
            }

            // Check if folder is now empty and delete it if it is
            const remainingFiles = fs.readdirSync(tempDir);
            if (remainingFiles.length === 0) {
                onLog(`📁 Directory is empty. Deleting workspace/portable_profile folder...`);
                fs.rmdirSync(tempDir);
                onLog(`   Folder deleted.`);
            } else {
                onLog(`📁 Folder contains ${remainingFiles.length} other files. Keeping folder.`);
            }

            return { success: true };
        } catch (err) {
            onLog(`❌ Failed to delete file: ${err.message}`);
            return { error: err.message };
        }
    }

    /**
     * Helper to download file and follow redirects
     */
    _downloadFile(urlStr, destPath, onLog) {
        return new Promise((resolve, reject) => {
            const parsedUrl = urlModule.parse(urlStr);
            const protocol = parsedUrl.protocol === 'https:' ? https : http;

            const request = protocol.get(urlStr, {
                headers: { 'User-Agent': 'vscode-dev-anywhere' }
            }, (response) => {
                // Follow redirects (301, 302, 307, 308)
                if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                    const redirectUrl = urlModule.resolve(urlStr, response.headers.location);
                    onLog(`   Following redirect to: ${redirectUrl}`);
                    this._downloadFile(redirectUrl, destPath, onLog).then(resolve).catch(reject);
                    return;
                }

                if (response.statusCode !== 200) {
                    reject(new Error(`Server returned HTTP ${response.statusCode}`));
                    return;
                }

                const fileStream = fs.createWriteStream(destPath);
                response.pipe(fileStream);

                fileStream.on('finish', () => {
                    fileStream.close();
                    resolve();
                });

                fileStream.on('error', (err) => {
                    fs.unlink(destPath, () => {}); // cleanup file on error
                    reject(err);
                });
            });

            request.on('error', (err) => {
                reject(err);
            });
        });
    }
}

module.exports = ProfileManager;
