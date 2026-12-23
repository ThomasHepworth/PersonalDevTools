#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = path.join(ROOT, "baseline.json");
const EXAMPLE_PATH = path.join(ROOT, "paths.example.json");
const DEFAULT_POLICY_DIR = path.join(
  os.homedir(),
  ".config",
  "personal-dev-tools",
);

function readJson(filePath) {
  const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!value || Array.isArray(value) || typeof value !== "object") {
    throw new Error(`${filePath} must contain a JSON object`);
  }
  return value;
}

function stripJsonComments(source) {
  let output = "";
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    const next = source[index + 1];

    if (lineComment) {
      if (character === "\n") {
        lineComment = false;
        output += character;
      }
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (!inString && character === "/" && next === "/") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (!inString && character === "/" && next === "*") {
      blockComment = true;
      index += 1;
      continue;
    }
    output += character;
    if (inString && escaped) {
      escaped = false;
    } else if (inString && character === "\\") {
      escaped = true;
    } else if (character === '"') {
      inString = !inString;
    }
  }
  return output.replace(/,(\s*[}\]])/g, "$1");
}

function readSettings(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const source = fs.readFileSync(filePath, "utf8");
  try {
    return JSON.parse(source);
  } catch {
    return JSON.parse(stripJsonComments(source));
  }
}

function expandPath(input) {
  if (input === "~") {
    return os.homedir();
  }
  if (input.startsWith("~/")) {
    return path.join(os.homedir(), input.slice(2));
  }
  return input;
}

export function normalisePolicy(policy) {
  const result = {
    readonlyPaths: [],
    readwritePaths: [],
    deniedPaths: [],
  };
  const seen = new Map();

  for (const key of Object.keys(result)) {
    if (!Array.isArray(policy[key])) {
      throw new Error(`path policy '${key}' must be an array`);
    }
    for (const rawPath of policy[key]) {
      if (typeof rawPath !== "string" || !rawPath.trim()) {
        throw new Error(`path policy '${key}' contains a non-string or empty path`);
      }
      if (/[<>]/.test(rawPath) || /__[^_]+__/.test(rawPath)) {
        throw new Error(
          `replace the placeholder ${rawPath} in your private path policy before applying it`,
        );
      }
      const resolvedPath = expandPath(rawPath.trim());
      if (!path.isAbsolute(resolvedPath) && resolvedPath !== os.homedir()) {
        throw new Error(`path must be absolute or begin with ~/: ${rawPath}`);
      }
      const previousKey = seen.get(resolvedPath);
      if (previousKey && previousKey !== key) {
        throw new Error(
          `${resolvedPath} appears in both ${previousKey} and ${key}; choose one access mode`,
        );
      }
      seen.set(resolvedPath, key);
      result[key].push(resolvedPath);
    }
  }
  return result;
}

export function mergeSettings(existing, policyPaths, baseline = readJson(BASELINE_PATH)) {
  const merged = {
    ...existing,
    ...baseline,
  };
  merged["chat.agent.sandbox.fileSystem.userConfiguredPaths"] = {
    ...policyPaths,
    deniedPaths: [...new Set([
      ...policyPaths.deniedPaths,
      expandPath("~/.ssh"),
      expandPath("~/.config/gh"),
      expandPath("~/.config/personal-dev-tools/gist-publisher"),
    ])],
  };
  return merged;
}

function vscodeSettingsPath() {
  if (process.env.VSCODE_SETTINGS_PATH) {
    return path.resolve(process.env.VSCODE_SETTINGS_PATH);
  }
  if (process.platform === "darwin") {
    return path.join(
      os.homedir(),
      "Library",
      "Application Support",
      "Code",
      "User",
      "settings.json",
    );
  }
  return path.join(os.homedir(), ".config", "Code", "User", "settings.json");
}

function policyPath() {
  return path.resolve(
    process.env.VSCODE_SANDBOX_POLICY ||
      path.join(DEFAULT_POLICY_DIR, "vscode-sandbox-paths.json"),
  );
}

function initPolicy(force = false) {
  const destination = policyPath();
  if (fs.existsSync(destination) && !force) {
    throw new Error(
      `${destination} already exists; edit it or rerun with --force to replace it`,
    );
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
  fs.copyFileSync(EXAMPLE_PATH, destination);
  fs.chmodSync(destination, 0o600);
  console.log(`Created private sandbox policy: ${destination}`);
  console.log("Replace every placeholder and configure the approved local paths.");
}

function loadPolicy() {
  const source = policyPath();
  if (!fs.existsSync(source)) {
    throw new Error(`missing private path policy: ${source}; run 'init' first`);
  }
  return {
    source,
    paths: normalisePolicy(readJson(source)),
  };
}

function preview() {
  const policy = loadPolicy();
  const settingsPath = vscodeSettingsPath();
  const current = readSettings(settingsPath);
  const merged = mergeSettings(current, policy.paths);
  const paths = merged["chat.agent.sandbox.fileSystem.userConfiguredPaths"];
  const managedKeys = Object.keys(merged).filter((key) =>
    Object.hasOwn(readJson(BASELINE_PATH), key),
  );
  console.log(`Policy: ${policy.source}`);
  console.log(`VS Code settings: ${settingsPath}`);
  console.log(`Managed keys: ${managedKeys.length}`);
  console.log(`Read-only paths: ${paths.readonlyPaths.length}`);
  console.log(`Read/write paths: ${paths.readwritePaths.length}`);
  console.log(`Denied paths: ${paths.deniedPaths.length}`);
  console.log("Dry run complete; no files changed.");
}

function apply() {
  const policy = loadPolicy();
  const settingsPath = vscodeSettingsPath();
  const current = readSettings(settingsPath);
  const merged = mergeSettings(current, policy.paths);
  const backupDirectory = path.resolve(
    process.env.VSCODE_SANDBOX_BACKUP_DIR ||
      path.join(DEFAULT_POLICY_DIR, "backups"),
  );
  fs.mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  if (fs.existsSync(settingsPath)) {
    const timestamp = new Date()
      .toISOString()
      .replaceAll("-", "")
      .replaceAll(":", "")
      .replace(".000Z", "Z");
    const backupPath = path.join(backupDirectory, `settings-${timestamp}.json`);
    fs.copyFileSync(settingsPath, backupPath);
    fs.chmodSync(backupPath, 0o600);
    console.log(`Backup: ${backupPath}`);
  }
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  const temporaryPath = `${settingsPath}.tmp`;
  fs.writeFileSync(
    temporaryPath,
    `${JSON.stringify(merged, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  fs.renameSync(temporaryPath, settingsPath);
  console.log(`Updated: ${settingsPath}`);
  console.log("Restart VS Code, then run /sandbox policy in a Copilot session.");
}

function usage() {
  console.log(`Usage:
  setup_vscode_sandbox init [--force]
  setup_vscode_sandbox check
  setup_vscode_sandbox dry-run
  setup_vscode_sandbox apply

Private policy:
  ${policyPath()}

Optional overrides:
  VSCODE_SANDBOX_POLICY=/path/to/private-policy.json
  VSCODE_SETTINGS_PATH=/path/to/settings.json
  VSCODE_SANDBOX_BACKUP_DIR=/path/to/private-backups`);
}

function main() {
  const [command = "dry-run", ...arguments_] = process.argv.slice(2);
  if (command === "init") {
    initPolicy(arguments_.includes("--force"));
  } else if (command === "check" || command === "dry-run") {
    preview();
  } else if (command === "apply") {
    preview();
    apply();
  } else {
    usage();
    if (command !== "help" && command !== "--help") {
      throw new Error(`unknown command: ${command}`);
    }
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(`vscode-sandbox: ${error.message}`);
    process.exitCode = 1;
  }
}
