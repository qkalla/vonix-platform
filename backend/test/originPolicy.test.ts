import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedWebSocketOrigin } from "../src/websocket/originPolicy.js";

test("allows configured production and app webview origins", () => {
  const configured = ["https://vonix.am"];
  assert.equal(isAllowedWebSocketOrigin("https://vonix.am", configured, "production"), true);
  assert.equal(isAllowedWebSocketOrigin("capacitor://localhost", configured, "production"), true);
  assert.equal(isAllowedWebSocketOrigin("ionic://localhost", configured, "production"), true);
});

test("allows local HTTP development origins on arbitrary ports", () => {
  assert.equal(isAllowedWebSocketOrigin("http://localhost:8081", [], "development"), true);
  assert.equal(isAllowedWebSocketOrigin("http://localhost:3000", [], "production"), true);
  assert.equal(isAllowedWebSocketOrigin("http://127.0.0.1:19006", [], "test"), true);
  assert.equal(isAllowedWebSocketOrigin("http://[::1]:8081", [], "development"), true);
  assert.equal(isAllowedWebSocketOrigin("https://127.0.0.1:8443", [], "production"), false);
  assert.equal(isAllowedWebSocketOrigin("http://localhost/path", [], "development"), false);
});

test("allows private LAN HTTP origins only in development and test", () => {
  for (const origin of [
    "http://192.168.1.9:8081",
    "http://10.0.0.12:19000",
    "http://172.20.10.2:8081",
  ]) {
    assert.equal(isAllowedWebSocketOrigin(origin, [], "development"), true, origin);
    assert.equal(isAllowedWebSocketOrigin(origin, [], "test"), true, origin);
    assert.equal(isAllowedWebSocketOrigin(origin, [], "production"), false, origin);
  }
  for (const origin of [
    "http://172.32.0.1:8081",
    "http://192.168.1.9.evil.test:8081",
    "http://192.168.1.9/path",
    "http://8.8.8.8:8081",
  ]) {
    assert.equal(isAllowedWebSocketOrigin(origin, [], "development"), false, origin);
  }
});

test("only accepts Capacitor and Ionic origins on local app hosts", () => {
  for (const protocol of ["capacitor", "ionic"]) {
    assert.equal(isAllowedWebSocketOrigin(`${protocol}://localhost`, [], "production"), true);
    assert.equal(isAllowedWebSocketOrigin(`${protocol}://127.0.0.1`, [], "production"), true);
    assert.equal(isAllowedWebSocketOrigin(`${protocol}://localhost:8081`, [], "production"), false);
    assert.equal(isAllowedWebSocketOrigin(`${protocol}://attacker.example`, [], "production"), false);
  }
});

test("rejects unknown external, malformed, and path-bearing origins", () => {
  for (const origin of [
    "https://attacker.example",
    "http://192.168.1.9:8081",
    "capacitor://attacker.example",
    "ionic://attacker.example",
    "https://vonix.am/path",
    "not-an-origin",
  ]) {
    assert.equal(isAllowedWebSocketOrigin(origin, ["https://vonix.am"], "production"), false, origin);
  }
  assert.equal(isAllowedWebSocketOrigin(undefined, [], "production"), true);
});
