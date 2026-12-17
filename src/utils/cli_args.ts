/**
 * yargs argument builders for every CLI entry point.
 *
 * Each builder takes the raw argv and returns the configured, unparsed yargs
 * instance; callers do `.parse()` themselves. Keeping the definitions here
 * (instead of at module top level in each script) makes them importable from
 * tests without running a migration, and keeps the yargs import in one place.
 */
import yargs from "yargs";

/**
 * Every builder starts here. Project keys, flag keys, environment keys, IDs and paths are
 * identifiers, so values that look like numbers stay strings: npm yargs would turn "1.0" into 1
 * and "0.50" into 0.5 (the deno.land port it replaced kept such values). Options that are numbers
 * are declared with .number(), which still coerces them.
 */
const cli = (argv: string[]) =>
  yargs(argv).parserConfiguration({
    "parse-numbers": false,
    "parse-positional-numbers": false,
  });

export const workflowArgs = (argv: string[]) =>
  cli(argv)
    .alias("f", "config")
    .option("config", {
      type: "string",
      description: "Path to workflow configuration YAML file",
    })
    .describe("f", "Path to workflow configuration YAML file")
    .option("dry-run", {
      type: "boolean",
      description:
        "Preview only: every step that writes to LaunchDarkly runs as a dry run, whatever the YAML says",
    });

export const sourceFromLdArgs = (argv: string[]) =>
  cli(argv)
    .alias("p", "projKey")
    .alias("domain", "domain")
    .describe("domain", "LaunchDarkly domain (default: app.launchdarkly.com)")
    .boolean("extract-segments")
    .default("extract-segments", false)
    .describe(
      "extract-segments",
      "Whether to extract segment data (default: false)",
    )
    .boolean("extract-big-segments")
    .default("extract-big-segments", false)
    .describe(
      "extract-big-segments",
      "Also export members of larger list-based (big) segments as CSV (default: false)",
    )
    .boolean("include-archived")
    .default("include-archived", false)
    .describe(
      "include-archived",
      "Also list archived flags (the API omits them by default) (default: false)",
    )
    .boolean("extract-views")
    .default("extract-views", true)
    .describe(
      "extract-views",
      "Extract views and their linked flags and segments (default: true; --extract-views=false to skip)",
    );

export const estimateArgs = (argv: string[]) =>
  cli(argv)
    .alias("p", "projKeySource")
    .alias("r", "rateLimit")
    .number("r")
    .demandOption(["p"]);

export const importFlagsArgs = (argv: string[]) =>
  cli(argv)
    .alias("f", "file")
    .alias("p", "project")
    .alias("d", "dry-run")
    .alias("u", "upsert")
    .alias("o", "output")
    .alias("domain", "domain")
    .boolean("d")
    .boolean("u")
    .default("u", false)
    .demandOption(["f", "p"])
    .describe("domain", "LaunchDarkly domain (default: app.launchdarkly.com)")
    .describe(
      "upsert",
      "Update existing flags instead of failing on conflict (409)",
    );

export const sourceFromSplitArgs = (argv: string[]) =>
  cli(argv)
    .alias("w", "workspace")
    .alias("p", "projKey")
    .alias("t", "tag")
    .alias("e", "environments")
    .alias("env-map", "envMap")
    .alias("split-base-url", "splitBaseUrl")
    .alias("ld-tag", "ldTag")
    .demandOption(["w", "p"])
    .describe("w", "Split workspace (project) ID or name")
    .describe(
      "p",
      "Source project key to write under data/launchdarkly-migrations/source/project/",
    )
    .describe("t", "Only extract Split flags/segments with this tag")
    .describe(
      "e",
      "Comma-separated Split environment names to extract (default: all)",
    )
    .describe(
      "env-map",
      "Split env → LD env key mapping, e.g. 'Prod-Default:production,Staging:test'",
    )
    .describe(
      "split-base-url",
      "Split API host (default: https://api.split.io)",
    )
    .describe(
      "ld-tag",
      "Tag applied to everything imported (default: imported-from-split)",
    );

export const revertArgs = (argv: string[]) =>
  cli(argv)
    .alias("p", "project")
    .alias("s", "source-project")
    .alias("d", "domain")
    .alias("f", "config")
    .alias("dry-run", "dry-run")
    .alias("delete-views", "delete-views")
    .alias("v", "views")
    .alias("use-source-data", "use-source-data")
    .boolean("dry-run")
    .boolean("delete-views")
    .boolean("use-source-data")
    .describe("p", "Destination project key")
    .describe("s", "Source project key (used to identify migrated flags)")
    .describe(
      "f",
      "Path to migration workflow YAML config (auto-detects settings)",
    )
    .describe("d", "LaunchDarkly domain (default: app.launchdarkly.com)")
    .describe(
      "dry-run",
      "Preview actions without making changes (overrides revert.dryRun; --no-dry-run forces a real run)",
    )
    .describe(
      "delete-views",
      "Delete views after unlinking flags (overrides revert.deleteViews)",
    )
    .describe(
      "v",
      "Comma-separated list of view keys to process (overrides revert.viewKeys and migration.targetView)",
    )
    .describe(
      "use-source-data",
      "Identify migrated flags from the sync manifest or extracted source data (default: true; --no-use-source-data scans the destination for description markers instead)",
    );

const MIGRATE_LIST_OPTIONS = ["environments", "include-flags", "exclude-flags"];

/** True unless the value is a string with a non-blank entry; "", " ", "," and a negated option's false are empty */
const isEmptyList = (value: unknown): boolean =>
  typeof value !== "string" ||
  value.split(",").every((s) => s.trim() === "");

/**
 * yargs coercions that reject an empty list (given once, in any repeat, or negated) and join
 * repeated values with commas, so `-e a -e b` reaches the script as "a,b" instead of an array
 */
const nonEmptyListCoercions = (keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, (value: unknown): string => {
    const values = [value].flat();
    if (values.some(isEmptyList)) {
      throw new Error(`--${key} requires a non-empty comma-separated list`);
    }
    return values.join(",");
  }]));

export const migrateArgs = (argv: string[]) =>
  cli(argv)
    .alias("p", "projKeySource")
    .alias("d", "projKeyDest")
    .alias("m", "assignMaintainerIds")
    .alias("s", "migrateSegments")
    .alias("c", "conflictPrefix")
    .string("tags")
    .alias("on-conflict", "onConflict")
    .choices("on-conflict", ["prompt", "skip", "overwrite", "prefix", "abort"])
    .alias("v", "targetView")
    .alias("e", "environments")
    .alias("env-map", "envMap")
    .alias("domain", "domain")
    .alias("f", "config")
    .alias("dry-run", "dryRun")
    .alias("i", "incremental")
    .alias("since", "since")
    .alias("include-flags", "includeFlags")
    .alias("exclude-flags", "excludeFlags")
    .string(["p", "d", "e", "include-flags", "exclude-flags"])
    // An empty list here would disable the filter and widen the migration
    .requiresArg(MIGRATE_LIST_OPTIONS)
    .coerce(nonEmptyListCoercions(MIGRATE_LIST_OPTIONS))
    .alias("concurrency", "concurrency")
    .alias("migrate-big-segments", "migrateBigSegments")
    .boolean("migrate-big-segments")
    .default("migrate-big-segments", undefined)
    .describe(
      "migrate-big-segments",
      "Import big segment members from CSVs exported during extraction (extract with --extract-big-segments)",
    )
    .number("concurrency")
    .default("concurrency", 10)
    .alias("create-project", "createProject")
    .alias("create-environments", "createEnvironments")
    .alias("adopt-unresolved", "adoptUnresolved")
    .boolean("adopt-unresolved")
    .default("adopt-unresolved", undefined)
    .describe(
      "adopt-unresolved",
      "Record the destination resources an incomplete sync manifest lists as untracked as this migration's copies (after verifying by hand that the aborted run created them)",
    )
    .alias("propagate-archived", "propagateArchived")
    .boolean("propagate-archived")
    .default("propagate-archived", undefined)
    .describe(
      "propagate-archived",
      "Archive the destination copy of a recorded flag that was archived in the source since it was migrated (default: true; --propagate-archived=false to skip)",
    )
    .alias("migrate-views", "migrateViews")
    .boolean("migrate-views")
    .default("migrate-views", undefined)
    .describe(
      "migrate-views",
      "Recreate the source project's views and link flags and segments to them (default: true; --migrate-views=false to skip)",
    )
    .alias("dest-project-name", "destProjectName")
    .string("dest-project-name")
    .boolean("m")
    .boolean("s")
    .boolean("dry-run")
    .boolean("incremental")
    .boolean("create-project")
    .boolean("create-environments")
    .default("m", false)
    .default("s", true)
    .describe(
      "c",
      "Prefix to use when resolving key conflicts (e.g., 'imported-')",
    )
    .describe(
      "tags",
      "Comma-separated tags to add to migrated flags and segments",
    )
    .describe(
      "on-conflict",
      "What to do when a flag/segment key already exists and is not a copy recorded in the sync manifest (recorded copies are always updated): prompt (interactive), skip, overwrite (default), prefix (requires -c), abort",
    )
    .describe("v", "View key to link all migrated flags to")
    .describe(
      "e",
      "Comma-separated list of environment keys to migrate (e.g., 'production,staging')",
    )
    .describe(
      "env-map",
      "Environment mapping in format 'source1:dest1,source2:dest2' (e.g., 'prod:production,dev:development')",
    )
    .describe(
      "domain",
      "Destination LaunchDarkly domain (default: app.launchdarkly.com)",
    )
    .describe(
      "f",
      "Path to YAML config file. CLI arguments override config file values.",
    )
    .describe("dry-run", "Preview migration without making any changes")
    .describe(
      "incremental",
      "Skip flags unchanged since last sync (version-based)",
    )
    .describe(
      "since",
      "Only sync flags modified after this date (ISO 8601, e.g. 2026-01-15)",
    )
    .describe(
      "include-flags",
      "Comma-separated list of flag keys to migrate (only these flags)",
    )
    .describe(
      "exclude-flags",
      "Comma-separated list of flag keys to exclude from migration",
    )
    .describe(
      "concurrency",
      "Max number of flags to migrate in parallel (default: 10)",
    )
    .describe(
      "create-project",
      "Create the destination project if it doesn't exist, with the migrated environments",
    )
    .describe(
      "dest-project-name",
      "Name for a project created by --create-project (default: destination key if it differs from the source key, else the source project name)",
    )
    .describe(
      "create-environments",
      "Create environments missing from the destination project using source environment settings",
    );

export const VERIFY_SEGMENTS_USAGE =
  "Usage: verify-segments.ts <sourceProj> <destProj> [keyPrefix] [--source-domain d] [--dest-domain d] [--env-map src:dest,...]";

export const verifySegmentsArgs = (argv: string[]) =>
  cli(argv)
    .usage(VERIFY_SEGMENTS_USAGE)
    // Project keys and prefixes are identifiers: "1e3" must stay "1e3", not become 1000
    .string("source-domain")
    .describe(
      "source-domain",
      "Source LaunchDarkly domain (default: app.launchdarkly.com)",
    )
    .string("dest-domain")
    .describe(
      "dest-domain",
      "Destination LaunchDarkly domain (default: app.launchdarkly.com)",
    )
    .string("env-map")
    .describe(
      "env-map",
      "Source to destination environment keys, 'src1:dest1,src2:dest2' (as for migrate --env-map)",
    );
