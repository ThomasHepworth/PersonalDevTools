import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { mergeSettings, normalisePolicy } from "./sync.mjs";

test("normalises local path policy without retaining placeholders", () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-policy-"));
  try {
    const policy = normalisePolicy({
      readonlyPaths: [`${temporaryRoot}/readonly`],
      readwritePaths: [`${temporaryRoot}/readwrite`],
      deniedPaths: [`${temporaryRoot}/denied`],
    });
    assert.deepEqual(policy, {
      readonlyPaths: [`${temporaryRoot}/readonly`],
      readwritePaths: [`${temporaryRoot}/readwrite`],
      deniedPaths: [`${temporaryRoot}/denied`],
    });
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("rejects unresolved placeholders", () => {
  assert.throws(
    () =>
      normalisePolicy({
        readonlyPaths: ["<READ_ONLY_PATH>"],
        readwritePaths: [],
        deniedPaths: [],
      }),
    /replace the placeholder/,
  );
});

test("accepts home-relative paths and rejects relative paths", () => {
  const policy = normalisePolicy({
    readonlyPaths: ["~/tools-readonly"],
    readwritePaths: [],
    deniedPaths: [],
  });
  assert.equal(
    policy.readonlyPaths[0],
    path.join(os.homedir(), "tools-readonly"),
  );
  assert.throws(
    () =>
      normalisePolicy({
        readonlyPaths: ["relative/path"],
        readwritePaths: [],
        deniedPaths: [],
      }),
    /must be absolute/,
  );
});

test("rejects conflicting access modes", () => {
  assert.throws(
    () =>
      normalisePolicy({
        readonlyPaths: ["/private/example"],
        readwritePaths: ["/private/example"],
        deniedPaths: [],
      }),
    /appears in both/,
  );
});

test("merge keeps unrelated settings and installs sandbox paths", () => {
  const merged = mergeSettings(
    { "editor.wordWrap": "on" },
    {
      readonlyPaths: ["/data/reference"],
      readwritePaths: ["/data/work"],
      deniedPaths: ["/data/private"],
    },
    {
      "chat.agent.sandbox.enabled": "on",
      "chat.agent.sandbox.fileSystem.userConfiguredPaths": {},
    },
  );
  assert.equal(merged["editor.wordWrap"], "on");
  assert.equal(merged["chat.agent.sandbox.enabled"], "on");
  assert.deepEqual(
    merged["chat.agent.sandbox.fileSystem.userConfiguredPaths"],
    {
      readonlyPaths: ["/data/reference"],
      readwritePaths: ["/data/work"],
      deniedPaths: [
        "/data/private",
        path.join(os.homedir(), ".ssh"),
        path.join(os.homedir(), ".config/gh"),
        path.join(os.homedir(), ".config/personal-dev-tools/gist-publisher"),
      ],
    },
  );
});

test("portable baseline defaults new agent sessions to managed worktrees", () => {
  const paths = { readonlyPaths: [], readwritePaths: [], deniedPaths: [] };
  const merged = mergeSettings(
    { "sessions.useWorktree": false, "chat.editorWindow.enableWorktree": false },
    paths,
  );
  assert.equal(merged["sessions.useWorktree"], true);
  assert.equal(merged["chat.editorWindow.enableWorktree"], true);
  assert.equal(merged["chat.agent.sandbox.enabled"], "on");
  assert.equal(merged["chat.agent.sandbox.allowUnsandboxedCommands"], false);
  const configured = merged["chat.agent.sandbox.fileSystem.userConfiguredPaths"];
  assert.deepEqual(configured.readonlyPaths, paths.readonlyPaths);
  assert.deepEqual(configured.readwritePaths, paths.readwritePaths);
});

test("gist workflow removes general GitHub credential forwarding and protects the host publisher", () => {
  const git = "chat.agent.sandbox.credentials.authenticategit";
  const gh = "chat.agent.sandbox.credentials.authenticategh";
  const merged = mergeSettings(
    { [git]: true, [gh]: true },
    { readonlyPaths: [], readwritePaths: [], deniedPaths: [] },
  );
  assert.equal(merged[git], false);
  assert.equal(merged[gh], false);
  assert.ok(merged["chat.agent.sandbox.fileSystem.userConfiguredPaths"].deniedPaths.includes(
    path.join(os.homedir(), ".config/personal-dev-tools/gist-publisher"),
  ));
});

test("portable baseline replaces existing AWS access rules", () => {
  const domainsKey = "chat.agent.sandbox.network.allowedDomains";
  const credentialsKey = "chat.agent.sandbox.credentials.envVars";
  const awsDomains = [
    "amazonaws.com",
    "*.amazonaws.com",
    "amazonaws.com.cn",
    "*.amazonaws.com.cn",
    "api.aws",
    "*.api.aws",
  ];
  const awsVariables = [
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
    "AWS_SESSION_TOKEN",
  ];
  const merged = mergeSettings(
    {
      [domainsKey]: ["github.com", ...awsDomains],
      [credentialsKey]: Object.fromEntries(
        awsVariables.map((name) => [name, { injectHosts: awsDomains }]),
      ),
    },
    { readonlyPaths: [], readwritePaths: [], deniedPaths: [] },
  );

  assert.ok(merged[domainsKey].includes("github.com"));
  assert.ok(merged[domainsKey].includes("duckdb.org"));
  assert.ok(!merged[domainsKey].some((domain) =>
    /(?:^|\.)(?:amazonaws\.com(?:\.cn)?|api\.aws)$/i.test(domain),
  ));
  assert.deepEqual(merged[credentialsKey], {});
});
