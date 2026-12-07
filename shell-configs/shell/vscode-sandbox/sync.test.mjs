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
      deniedPaths: ["/data/private"],
    },
  );
});
