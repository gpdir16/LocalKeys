const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");

const SERVER_INFO_PATH = path.join(os.homedir(), ".localkeys", "server-info.json");
const VAULT_LOCKED = { success: false, error: "Vault is locked" };
const SYSTEM_VAULT_ID = "system";

class HttpServer {
    constructor(vaultManager, logger) {
        this.vaultManager = vaultManager;
        this.logger = logger;
        this.server = null;
        this.port = 0;
        this.host = "localhost";
        this.isUnlocked = false;
        this.authToken = this.generateAuthToken();
        this.approvalCallback = null;
    }

    generateAuthToken() {
        return crypto.randomBytes(32).toString("hex");
    }

    async start() {
        return new Promise((resolve, reject) => {
            this.server = http.createServer((req, res) => {
                this.handleRequest(req, res);
            });

            this.server.listen(0, this.host, () => {
                this.port = this.server.address().port;

                try {
                    fs.mkdirSync(path.dirname(SERVER_INFO_PATH), { recursive: true });
                } catch {}

                try {
                    fs.writeFileSync(
                        SERVER_INFO_PATH,
                        JSON.stringify({
                            host: this.host,
                            port: this.port,
                            authToken: this.authToken,
                            pid: process.pid,
                        }),
                    );

                    try {
                        fs.chmodSync(SERVER_INFO_PATH, 0o600);
                    } catch (error) {
                        console.error("Failed to set server-info.json permissions:", error.message);
                    }
                } catch (error) {
                    console.error("Failed to write server-info.json:", error.message);
                }

                resolve({
                    host: this.host,
                    port: this.port,
                    authToken: this.authToken,
                });
            });

            this.server.on("error", (error) => {
                reject(error);
            });
        });
    }

    async stop() {
        if (this.server) {
            return new Promise((resolve) => {
                this.server.close(() => {
                    try {
                        if (fs.existsSync(SERVER_INFO_PATH)) {
                            const current = JSON.parse(fs.readFileSync(SERVER_INFO_PATH, "utf8"));
                            if (current.port === this.port) {
                                fs.unlinkSync(SERVER_INFO_PATH);
                            }
                        }
                    } catch {}

                    // 리소스 정리
                    this.server = null;
                    this.authToken = null;
                    this.port = 0;
                    this.isUnlocked = false;

                    resolve();
                });
            });
        }
    }

    authenticateRequest(req, res) {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: "Authorization required" }));
            return false;
        }

        const token = authHeader.substring(7);
        const expected = Buffer.from(this.authToken, "utf8");
        const received = Buffer.from(token, "utf8");
        if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: "Invalid token" }));
            return false;
        }

        return true;
    }

    setCorsHeaders(res) {
        res.setHeader("Access-Control-Allow-Origin", "http://localhost");
        res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    }

    async handleRequest(req, res) {
        try {
            this.setCorsHeaders(res);

            if (req.method === "OPTIONS") {
                res.writeHead(200);
                res.end();
                return;
            }

            if (req.method !== "POST") {
                res.writeHead(405, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: false, error: "Method not allowed" }));
                return;
            }

            if (!this.authenticateRequest(req, res)) {
                return;
            }

            const body = await this.parseRequestBody(req);
            const action = body && typeof body === "object" ? body.action : undefined;
            const data = body && typeof body === "object" ? body.data : undefined;

            const result = await this.handleAction(action, data);

            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
        } catch (error) {
            const statusCode = error?.message === "Request too large" ? 413 : 500;
            res.writeHead(statusCode, { "Content-Type": "application/json" });
            res.end(
                JSON.stringify({
                    success: false,
                    error: error.message,
                }),
            );
        }
    }

    parseRequestBody(req) {
        return new Promise((resolve, reject) => {
            const chunks = [];
            let totalLength = 0;
            const MAX_BODY_SIZE = 1024 * 1024; // 1MB

            req.on("data", (chunk) => {
                totalLength += chunk.length;
                if (totalLength > MAX_BODY_SIZE) {
                    req.destroy();
                    reject(new Error("Request too large"));
                    return;
                }
                chunks.push(chunk);
            });

            req.on("end", () => {
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
                } catch (error) {
                    reject(new Error("Invalid JSON"));
                }
            });

            req.on("error", reject);
        });
    }

    async _getVault(vaultName) {
        if (!this.vaultManager) return null;
        // --vault 없이 호출 시 항상 System 금고 사용
        const vault = vaultName ? await this.vaultManager.getVaultByName(vaultName) : this.vaultManager.vaults.get(SYSTEM_VAULT_ID) || null;
        if (!vault || vault.isLocked) return null;
        return vault;
    }

    async handleAction(action, data) {
        try {
            let result;
            const safeData = data && typeof data === "object" && !Array.isArray(data) ? data : {};
            const vault = await this._getVault(safeData.vaultName || null);

            switch (action) {
                case "listProjects":
                    if (!this.isUnlocked || !vault) {
                        result = VAULT_LOCKED;
                    } else {
                        result = { success: true, data: vault.getProjects() };
                    }
                    break;

                case "listSecretKeys":
                    if (!this.isUnlocked || !vault) {
                        result = VAULT_LOCKED;
                    } else {
                        const secrets = vault.getSecrets(safeData.projectName);
                        const keys = Object.keys(secrets);
                        if (keys.length === 0) {
                            result = { success: true, data: [] };
                        } else {
                            const approvalResult = await this.requestBatchApproval(vault, safeData.projectName, keys, "read");
                            if (approvalResult.approved) {
                                result = { success: true, data: keys };
                            } else {
                                const reason = approvalResult.reason || "User denied";
                                result = { success: false, error: `Access denied: ${reason}` };
                            }
                        }
                    }
                    break;

                case "getAllSecrets":
                    if (!this.isUnlocked || !vault) {
                        result = VAULT_LOCKED;
                    } else {
                        const secrets = vault.getSecrets(safeData.projectName);
                        const keys = Object.keys(secrets);

                        if (keys.length === 0) {
                            result = { success: true, data: {} };
                        } else {
                            const approvalResult = await this.requestBatchApproval(vault, safeData.projectName, keys, "read");

                            if (approvalResult.approved) {
                                result = { success: true, data: secrets };
                            } else {
                                const reason = approvalResult.reason || "User denied";
                                result = { success: false, error: `Access denied: ${reason}` };
                            }
                        }
                    }
                    break;

                case "getBatchSecrets":
                    if (!this.isUnlocked || !vault) {
                        result = VAULT_LOCKED;
                    } else if (!vault.projectExists(safeData.projectName)) {
                        result = { success: false, error: `Project '${safeData.projectName}' does not exist` };
                    } else {
                        const keys = Array.isArray(safeData.keys) ? safeData.keys.filter((k) => typeof k === "string") : [];
                        if (keys.length === 0) {
                            result = { success: true, data: {} };
                            break;
                        }
                        const approvalResult = await this.requestBatchApproval(vault, safeData.projectName, keys, "read");

                        if (approvalResult.approved) {
                            const secrets = Object.create(null);
                            for (const key of keys) {
                                try {
                                    secrets[key] = vault.getSecret(safeData.projectName, key);
                                } catch (error) {}
                            }
                            result = { success: true, data: secrets };
                        } else {
                            const reason = approvalResult.reason || "User denied";
                            result = { success: false, error: `Access denied: ${reason}` };
                        }
                    }
                    break;

                case "getSecret":
                    if (!this.isUnlocked || !vault) {
                        result = VAULT_LOCKED;
                    } else if (!vault.projectExists(safeData.projectName)) {
                        result = { success: false, error: `Project '${safeData.projectName}' does not exist` };
                    } else if (!vault.secretExists(safeData.projectName, safeData.key)) {
                        result = { success: false, error: `Secret '${safeData.key}' does not exist in project '${safeData.projectName}'` };
                    } else {
                        const approvalResult = await this.requestBatchApproval(vault, safeData.projectName, [safeData.key], "read");

                        if (approvalResult.approved) {
                            const value = vault.getSecret(safeData.projectName, safeData.key);
                            result = { success: true, data: value };
                        } else {
                            const reason = approvalResult.reason || "User denied";
                            result = { success: false, error: `Access denied: ${reason}` };
                        }
                    }
                    break;

                case "setSecret":
                    if (!this.isUnlocked || !vault) {
                        result = VAULT_LOCKED;
                    } else if (!vault.projectExists(safeData.projectName)) {
                        result = { success: false, error: `Project '${safeData.projectName}' does not exist` };
                    } else if (typeof safeData.key !== "string" || !safeData.key.trim()) {
                        result = { success: false, error: "Secret key cannot be empty" };
                    } else {
                        const approvalResult = await this.requestBatchApproval(vault, safeData.projectName, [safeData.key], "write");
                        if (approvalResult.approved) {
                            vault.setSecret(safeData.projectName, safeData.key, safeData.value);
                            await vault.saveNow();
                            result = { success: true };
                        } else {
                            const reason = approvalResult.reason || "User denied";
                            result = { success: false, error: `Access denied: ${reason}` };
                        }
                    }
                    break;

                case "listVaults":
                    if (!this.isUnlocked) {
                        result = VAULT_LOCKED;
                    } else {
                        result = { success: true, data: this.vaultManager ? this.vaultManager.getVaultList() : [] };
                    }
                    break;

                case "status":
                    result = {
                        success: true,
                        data: {
                            isUnlocked: this.isUnlocked,
                            version: "1.0.0",
                        },
                    };
                    break;

                default:
                    result = { success: false, error: "Unknown action" };
            }

            return result;
        } catch (error) {
            const out = { success: false, error: error.message };
            if (error.code) {
                out.code = error.code;
            }
            return out;
        }
    }

    setUnlocked(unlocked) {
        this.isUnlocked = unlocked;
        this.logger.logLock(`Vault ${unlocked ? "unlocked" : "locked"}`);
    }

    setApprovalCallback(callback) {
        this.approvalCallback = callback;
    }

    async requestBatchApproval(vault, projectName, keys, action = "read") {
        if (vault && vault.isProjectAutoApproveEnabled(projectName)) {
            this.logger.logAccess(`Access auto-approved (${action})`, projectName, keys.join(", "));
            return { approved: true };
        }

        if (!this.approvalCallback) {
            return { approved: false, reason: "No approval handler available" };
        }

        return await this.approvalCallback(projectName, keys, action);
    }
}

module.exports = HttpServer;
