/**
 * node:test suite for Electron mainWindow in-app OAuth URL allowlist (`isAllowedInAppAuthUrl`).
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  isAllowedInAppAuthUrl,
  TZP_DEV_API_URL,
  TZP_DEV_WEB_URL,
  TZP_PROD_API_URL,
  TZP_PROD_WEB_URL,
} from "../src/config";

describe("isAllowedInAppAuthUrl", () => {
  const prodOpts = {
    webUrl: TZP_PROD_WEB_URL,
    apiUrls: [TZP_PROD_API_URL],
    allowFileProtocol: false,
  };

  const devOpts = {
    webUrl: TZP_DEV_WEB_URL,
    apiUrls: [TZP_DEV_API_URL],
    allowFileProtocol: false,
  };

  test("allows WEB_URL origin in production and dev", () => {
    assert.equal(isAllowedInAppAuthUrl(`${TZP_PROD_WEB_URL}/profile`, prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl(`${TZP_PROD_WEB_URL}/profile?token=abc`, prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl("http://localhost:5173/profile", devOpts), true);
    assert.equal(isAllowedInAppAuthUrl("http://127.0.0.1:5173/upload", devOpts), true);
    assert.equal(isAllowedInAppAuthUrl("http://localhost:5173/profile", prodOpts), false);
  });

  test("allows API_URL only under /api/v1/auth/ (including localhost <-> 127.0.0.1 in dev)", () => {
    assert.equal(isAllowedInAppAuthUrl(`${TZP_PROD_API_URL}/api/v1/auth/bnet`, prodOpts), true);
    assert.equal(
      isAllowedInAppAuthUrl(`${TZP_PROD_API_URL}/api/v1/auth/bnet/callback?code=123`, prodOpts),
      true,
    );
    assert.equal(isAllowedInAppAuthUrl(`${TZP_PROD_API_URL}/api/v1/matches`, prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl(`${TZP_PROD_API_URL}/api/v1/auth/../health`, prodOpts), false);

    assert.equal(isAllowedInAppAuthUrl("http://localhost:4000/api/v1/auth/bnet", devOpts), true);
    assert.equal(isAllowedInAppAuthUrl("http://127.0.0.1:4000/api/v1/auth/bnet/callback", devOpts), true);
    assert.equal(isAllowedInAppAuthUrl("http://localhost:4000/api/v1/health", devOpts), false);
  });

  test("allows Battle.net, Blizzard, and Battle.net CN HTTPS hostnames", () => {
    assert.equal(isAllowedInAppAuthUrl("https://oauth.battle.net/authorize?client_id=1", prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl("https://account.battle.net/login/en/", prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl("https://battle.net/login", prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl("https://blizzard.com/en-us/", prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl("https://login.blizzard.com/oauth", prodOpts), true);
    assert.equal(isAllowedInAppAuthUrl("https://oauth.battlenet.com.cn/authorize", prodOpts), true);
  });

  test("rejects external sites, spoofed hostnames, and unsafe protocols", () => {
    assert.equal(isAllowedInAppAuthUrl("https://github.com/Dang-FSD/TZP.GG", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("https://discord.gg/tzp", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("https://forms.gle/feedback", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("https://evil-battle.net/login", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("https://battle.net.evil.com/login", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("https://blizzard.com.evil.com/", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("http://oauth.battle.net/authorize", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("javascript:alert(1)", prodOpts), false);
    assert.equal(isAllowedInAppAuthUrl("file:///C:/Users/test/index.html", prodOpts), false);
    assert.equal(
      isAllowedInAppAuthUrl("file:///C:/Users/test/index.html", { ...prodOpts, allowFileProtocol: true }),
      true,
    );
    assert.equal(isAllowedInAppAuthUrl("not-a-valid-url", prodOpts), false);
  });
});
