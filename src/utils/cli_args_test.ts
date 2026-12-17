/**
 * Characterization tests for the CLI argument builders in cli_args.ts.
 *
 * They pin down how every entry point parses its arguments (defaults, aliases,
 * negation, coercion, choices, positionals, unknown flags, help text) so that a
 * change of yargs implementation shows up as a test failure instead of a
 * silent change in migration behavior.
 */
import {
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assertSnapshot } from "https://deno.land/std@0.224.0/testing/snapshot.ts";
import {
  estimateArgs,
  importFlagsArgs,
  migrateArgs,
  revertArgs,
  sourceFromLdArgs,
  sourceFromSplitArgs,
  verifySegmentsArgs,
  workflowArgs,
} from "./cli_args.ts";

// deno-lint-ignore no-explicit-any
type Builder = (argv: string[]) => any;

/** Parses argv; usage errors throw instead of exiting the process. */
// deno-lint-ignore no-explicit-any
const parse = (build: Builder, argv: string[]): Record<string, any> => {
  const result = build(argv)
    .exitProcess(false)
    .fail((msg: string, err: Error | undefined) => {
      throw err ?? new Error(msg);
    })
    .parse();
  // $0 is the runtime/script name and differs between yargs implementations.
  const { $0: _ignored, ...rest } = result;
  return rest;
};

const parseError = (build: Builder, argv: string[]): string => {
  try {
    parse(build, argv);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error(`expected a usage error for ${JSON.stringify(argv)}`);
};

// ==================== migrate ====================

const MIGRATE_DEFAULTS = {
  _: [],
  concurrency: 10,
  m: false,
  assignMaintainerIds: false,
  "assign-maintainer-ids": false,
  s: true,
  migrateSegments: true,
  "migrate-segments": true,
  // .default(..., undefined): must stay present-but-undefined, not become false,
  // so the config-file merge can tell "not passed" from "passed false".
  "migrate-big-segments": undefined,
  migrateBigSegments: undefined,
  "adopt-unresolved": undefined,
  adoptUnresolved: undefined,
  "propagate-archived": undefined,
  propagateArchived: undefined,
  "migrate-views": undefined,
  migrateViews: undefined,
};

Deno.test("migrate: defaults with no arguments", () => {
  assertEquals(parse(migrateArgs, []), MIGRATE_DEFAULTS);
});

Deno.test("migrate: tri-state booleans are undefined, not false, when omitted", () => {
  const args = parse(migrateArgs, []);
  for (
    const key of [
      "migrate-big-segments",
      "migrateBigSegments",
      "adopt-unresolved",
      "adoptUnresolved",
      "propagate-archived",
      "propagateArchived",
      "migrate-views",
      "migrateViews",
    ]
  ) {
    assertEquals(key in args, true, `${key} should be present`);
    assertEquals(args[key], undefined, `${key} should be undefined`);
  }
});

Deno.test("migrate: aliases, coercion, choices and repeated flags", () => {
  assertEquals(
    parse(migrateArgs, [
      "-p",
      "a",
      "-d",
      "b",
      "--dry-run",
      "--concurrency",
      "5",
      "--on-conflict",
      "skip",
      "-e",
      "x",
      "-e",
      "y",
    ]),
    {
      ...MIGRATE_DEFAULTS,
      p: "a",
      projKeySource: "a",
      "proj-key-source": "a",
      d: "b",
      projKeyDest: "b",
      "proj-key-dest": "b",
      "dry-run": true,
      dryRun: true,
      concurrency: 5,
      "on-conflict": "skip",
      onConflict: "skip",
      // Repeated list options are joined into one comma-separated string.
      e: "x,y",
      environments: "x,y",
    },
  );
});

Deno.test("migrate: camelCase spelling is equivalent to kebab-case", () => {
  const kebab = parse(migrateArgs, ["--dry-run", "--env-map", "a:b"]);
  const camel = parse(migrateArgs, ["--dryRun", "--envMap", "a:b"]);
  assertEquals(camel.dryRun, true);
  assertEquals(camel["dry-run"], true);
  assertEquals(camel.envMap, "a:b");
  assertEquals(camel["env-map"], "a:b");
  assertEquals(camel, kebab);
});

Deno.test("migrate: --tags stays a string even when numeric", () => {
  assertEquals(parse(migrateArgs, ["--tags", "123"]).tags, "123");
});

Deno.test("migrate: non-numeric --concurrency becomes NaN", () => {
  const { concurrency } = parse(migrateArgs, ["--concurrency", "abc"]);
  assertEquals(Number.isNaN(concurrency), true);
});

Deno.test("migrate: boolean negation and =false forms", () => {
  const args = parse(migrateArgs, [
    "--propagate-archived=false",
    "--no-migrate-views",
    "--no-dry-run",
    "--adopt-unresolved",
    "--migrate-big-segments",
  ]);
  assertEquals(args["propagate-archived"], false);
  assertEquals(args.propagateArchived, false);
  assertEquals(args["migrate-views"], false);
  assertEquals(args.migrateViews, false);
  assertEquals(args["dry-run"], false);
  assertEquals(args.dryRun, false);
  assertEquals(args["adopt-unresolved"], true);
  assertEquals(args.adoptUnresolved, true);
  assertEquals(args["migrate-big-segments"], true);
  assertEquals(args.migrateBigSegments, true);
});

Deno.test("migrate: -m / -s short booleans", () => {
  const args = parse(migrateArgs, ["-m", "--no-s"]);
  assertEquals(args.m, true);
  assertEquals(args.assignMaintainerIds, true);
  assertEquals(args.s, false);
  assertEquals(args.migrateSegments, false);
});

Deno.test("migrate: unknown flags are accepted and camelCased", () => {
  const args = parse(migrateArgs, ["--foo-bar", "1"]);
  assertEquals(args["foo-bar"], "1");
  assertEquals(args.fooBar, "1");
});

Deno.test("migrate: --include-flags / --exclude-flags preserve numeric-looking values", () => {
  for (const value of ["0.0", "0.50"]) {
    for (
      const [kebab, camel] of [
        ["include-flags", "includeFlags"],
        ["exclude-flags", "excludeFlags"],
      ]
    ) {
      for (const spelling of [kebab, camel]) {
        const args = parse(migrateArgs, [`--${spelling}`, value]);
        assertEquals(args[kebab], value);
        assertEquals(args[camel], value);
      }
    }
  }
});

const FILTER_OPTIONS = [
  "--include-flags",
  "--includeFlags",
  "--exclude-flags",
  "--excludeFlags",
  "-e",
  "--environments",
];

Deno.test("migrate: bare filter options are usage errors", () => {
  for (const option of FILTER_OPTIONS) {
    assertStringIncludes(
      parseError(migrateArgs, [option]),
      "Not enough arguments following",
    );
    assertStringIncludes(
      parseError(migrateArgs, [option, "--dry-run"]),
      "Not enough arguments following",
    );
  }
});

Deno.test("migrate: filter options with an empty list are usage errors", () => {
  for (const option of FILTER_OPTIONS) {
    for (const value of ["", " ", ",", " , "]) {
      assertStringIncludes(
        parseError(migrateArgs, [option, value]),
        "requires a non-empty comma-separated list",
      );
    }
  }
  assertStringIncludes(
    parseError(migrateArgs, ["--include-flags="]),
    "requires a non-empty comma-separated list",
  );
  for (const option of ["--exclude-flags=", "--environments=", "-e="]) {
    assertStringIncludes(
      parseError(migrateArgs, [option]),
      "requires a non-empty comma-separated list",
    );
  }
  assertStringIncludes(
    parseError(migrateArgs, ["-e", "x", "-e", ""]),
    "requires a non-empty comma-separated list",
  );
});

Deno.test("migrate: negated filter options are usage errors", () => {
  for (
    const option of [
      "--no-include-flags",
      "--no-includeFlags",
      "--no-exclude-flags",
      "--no-excludeFlags",
      "--no-e",
      "--no-environments",
    ]
  ) {
    assertStringIncludes(
      parseError(migrateArgs, [option]),
      "requires a non-empty comma-separated list",
    );
  }
});

Deno.test("migrate: repeated filter options are joined into one list", () => {
  const args = parse(migrateArgs, [
    "--include-flags",
    "a",
    "--includeFlags",
    "b,c",
    "--exclude-flags",
    "x",
    "--exclude-flags",
    "y",
    "-e",
    "prod",
    "--environments",
    "0.0",
  ]);
  assertEquals(args.includeFlags, "a,b,c");
  assertEquals(args["include-flags"], "a,b,c");
  assertEquals(args.excludeFlags, "x,y");
  assertEquals(args["exclude-flags"], "x,y");
  assertEquals(args.environments, "prod,0.0");
  assertEquals(args.e, "prod,0.0");
});

Deno.test("migrate: filter lists with some blank entries are accepted", () => {
  for (const value of ["a,,b", "a, ", " ,a"]) {
    const args = parse(migrateArgs, [
      "--include-flags",
      value,
      "--exclude-flags",
      value,
      "-e",
      value,
    ]);
    assertEquals(args.includeFlags, value);
    assertEquals(args.excludeFlags, value);
    assertEquals(args.environments, value);
  }
  assertEquals(parse(migrateArgs, ["--include-flags=a"]).includeFlags, "a");
});

Deno.test("migrate: project keys, environments and other values stay strings", () => {
  const args = parse(migrateArgs, [
    "-p",
    "0.0",
    "-d",
    "0.50",
    "-e",
    "007",
    "-c",
    "1",
    "-v",
    "123",
    "--since",
    "2026",
  ]);
  assertEquals(args.projKeySource, "0.0");
  assertEquals(args.projKeyDest, "0.50");
  assertEquals(args.environments, "007");
  assertEquals(args.conflictPrefix, "1");
  assertEquals(args.targetView, "123");
  assertEquals(args.since, "2026");
});

Deno.test("migrate: invalid --on-conflict choice is rejected", () => {
  const message = parseError(migrateArgs, ["--on-conflict", "bogus"]);
  assertStringIncludes(message, "Invalid values");
  assertStringIncludes(message, 'Given: "bogus"');
  assertStringIncludes(
    message,
    'Choices: "prompt", "skip", "overwrite", "prefix", "abort"',
  );
});

Deno.test("migrate: every valid --on-conflict choice is accepted", () => {
  for (const choice of ["prompt", "skip", "overwrite", "prefix", "abort"]) {
    assertEquals(
      parse(migrateArgs, ["--on-conflict", choice]).onConflict,
      choice,
    );
  }
});

// ==================== workflow ====================

Deno.test("workflow: no arguments", () => {
  assertEquals(parse(workflowArgs, []), { _: [] });
});

Deno.test("workflow: -f / --config alias and --dry-run", () => {
  assertEquals(parse(workflowArgs, ["-f", "x.yaml", "--dry-run"]), {
    _: [],
    f: "x.yaml",
    config: "x.yaml",
    "dry-run": true,
    dryRun: true,
  });
  assertEquals(parse(workflowArgs, ["--config", "x.yaml"]).f, "x.yaml");
});

Deno.test("workflow: positional YAML path lands in _", () => {
  assertEquals(parse(workflowArgs, ["examples/workflow-full.yaml"]), {
    _: ["examples/workflow-full.yaml"],
  });
});

Deno.test("workflow: a leading -- is stripped from positionals", () => {
  assertEquals(parse(workflowArgs, ["--", "x.yaml"]), { _: ["x.yaml"] });
});

Deno.test("workflow: --no-dry-run is false, not unset", () => {
  assertEquals(parse(workflowArgs, ["--no-dry-run"])["dry-run"], false);
});

// ==================== source-from-ld ====================

Deno.test("source-from-ld: defaults", () => {
  assertEquals(parse(sourceFromLdArgs, []), {
    _: [],
    "extract-segments": false,
    extractSegments: false,
    "extract-big-segments": false,
    extractBigSegments: false,
    "include-archived": false,
    includeArchived: false,
    "extract-views": true,
    extractViews: true,
  });
});

Deno.test("source-from-ld: --extract-views=false and flags", () => {
  const args = parse(sourceFromLdArgs, [
    "-p",
    "proj",
    "--extract-views=false",
    "--extract-segments",
    "--domain",
    "app.eu.launchdarkly.com",
  ]);
  assertEquals(args.projKey, "proj");
  assertEquals(args["proj-key"], "proj");
  assertEquals(args.extractViews, false);
  assertEquals(args.extractSegments, true);
  assertEquals(args.domain, "app.eu.launchdarkly.com");
});

Deno.test("source-from-ld: a numeric-looking project key stays a string", () => {
  // The deno.land port turned "1e3" into 1000; keys are identifiers, so it stays "1e3"
  assertEquals(parse(sourceFromLdArgs, ["-p", "1e3"]).projKey, "1e3");
});

// ==================== estimate-migration-time ====================

Deno.test("estimate: -p is required", () => {
  assertStringIncludes(
    parseError(estimateArgs, []),
    "Missing required argument: p",
  );
});

Deno.test("estimate: -p and numeric -r", () => {
  assertEquals(parse(estimateArgs, ["-p", "a", "-r", "7"]), {
    _: [],
    p: "a",
    projKeySource: "a",
    "proj-key-source": "a",
    r: 7,
    rateLimit: 7,
    "rate-limit": 7,
  });
});

// ==================== import-flags ====================

Deno.test("import-flags: -f and -p are required", () => {
  assertStringIncludes(
    parseError(importFlagsArgs, ["-f", "f"]),
    "Missing required argument: p",
  );
  assertStringIncludes(
    parseError(importFlagsArgs, ["-p", "p"]),
    "Missing required argument: f",
  );
});

Deno.test("import-flags: aliases and defaults", () => {
  assertEquals(parse(importFlagsArgs, ["-f", "f", "-p", "p", "-d"]), {
    _: [],
    f: "f",
    file: "f",
    p: "p",
    project: "p",
    d: true,
    "dry-run": true,
    dryRun: true,
    u: false,
    upsert: false,
  });
  assertEquals(
    parse(importFlagsArgs, ["-f", "f", "-p", "p", "-u"]).upsert,
    true,
  );
});

// ==================== source-from-split ====================

Deno.test("source-from-split: -w and -p are required", () => {
  assertStringIncludes(
    parseError(sourceFromSplitArgs, ["-w", "ws"]),
    "Missing required argument: p",
  );
  assertStringIncludes(
    parseError(sourceFromSplitArgs, ["-p", "pk"]),
    "Missing required argument: w",
  );
});

Deno.test("source-from-split: aliases", () => {
  assertEquals(
    parse(sourceFromSplitArgs, [
      "-w",
      "ws",
      "-p",
      "pk",
      "--env-map",
      "a:b",
      "--split-base-url",
      "https://x",
      "--ld-tag",
      "t",
    ]),
    {
      _: [],
      w: "ws",
      workspace: "ws",
      p: "pk",
      projKey: "pk",
      "proj-key": "pk",
      "env-map": "a:b",
      envMap: "a:b",
      "split-base-url": "https://x",
      splitBaseUrl: "https://x",
      "ld-tag": "t",
      ldTag: "t",
    },
  );
});

// ==================== revert ====================

Deno.test("revert: no arguments leaves every flag unset", () => {
  assertEquals(parse(revertArgs, []), { _: [] });
});

Deno.test("revert: --no-dry-run and --no-use-source-data are explicit false", () => {
  assertEquals(
    parse(revertArgs, [
      "-p",
      "d",
      "-s",
      "s",
      "--no-dry-run",
      "--no-use-source-data",
    ]),
    {
      _: [],
      p: "d",
      project: "d",
      s: "s",
      "source-project": "s",
      sourceProject: "s",
      "dry-run": false,
      dryRun: false,
      "use-source-data": false,
      useSourceData: false,
    },
  );
});

Deno.test("revert: -v / --views, -f and -d aliases", () => {
  const args = parse(revertArgs, ["-v", "a,b", "-f", "c.yaml", "-d", "dom"]);
  assertEquals(args.views, "a,b");
  assertEquals(args.config, "c.yaml");
  assertEquals(args.domain, "dom");
});

// ==================== verify-segments ====================

Deno.test("verify-segments: positionals stay strings", () => {
  assertEquals(
    parse(verifySegmentsArgs, ["1e3", "007", "pre", "--source-domain", "a.b"]),
    {
      _: ["1e3", "007", "pre"],
      "source-domain": "a.b",
      sourceDomain: "a.b",
    },
  );
});

Deno.test("verify-segments: domains and env-map are strings", () => {
  const args = parse(verifySegmentsArgs, [
    "p1",
    "p2",
    "--dest-domain",
    "123",
    "--env-map",
    "a:b,c:d",
  ]);
  assertEquals(args.destDomain, "123");
  assertEquals(args.envMap, "a:b,c:d");
});

// ==================== help text ====================

const HELP_BUILDERS: Record<string, Builder> = {
  migrate: migrateArgs,
  workflow: workflowArgs,
  "source-from-ld": sourceFromLdArgs,
  estimate: estimateArgs,
  "import-flags": importFlagsArgs,
  "source-from-split": sourceFromSplitArgs,
  revert: revertArgs,
  "verify-segments": verifySegmentsArgs,
};

for (const [name, build] of Object.entries(HELP_BUILDERS)) {
  Deno.test(`help text: ${name}`, async (t) => {
    // Fixed script name and width keep the output independent of the runtime.
    const help = await build([]).scriptName("test").wrap(100).getHelp();
    await assertSnapshot(t, help);
  });
}

Deno.test("parse() is synchronous (scripts rely on it)", () => {
  const result = migrateArgs([]).exitProcess(false).parse();
  assertEquals(typeof result.then, "undefined");
});

// ==================== every command ====================

Deno.test("every command keeps numeric-looking keys as strings", () => {
  const values = ["1.0", "0.50", "1e3", "007", "42"];
  const cases: [string, Builder, string[], string[]][] = [
    ["workflow", workflowArgs, ["f"], []],
    ["source-from-ld", sourceFromLdArgs, ["p", "domain"], []],
    ["estimate", estimateArgs, ["p"], []],
    ["import-flags", importFlagsArgs, ["f", "p", "o", "domain"], []],
    [
      "source-from-split",
      sourceFromSplitArgs,
      ["w", "p", "t", "e", "env-map"],
      [],
    ],
    ["revert", revertArgs, ["p", "s", "d", "f", "v"], []],
    ["migrate", migrateArgs, [
      "p",
      "d",
      "c",
      "v",
      "e",
      "f",
      "since",
      "include-flags",
      "exclude-flags",
    ], []],
    ["verify-segments", verifySegmentsArgs, [
      "source-domain",
      "dest-domain",
      "env-map",
    ], ["a", "b"]],
  ];
  for (const [name, build, options, positionals] of cases) {
    for (const value of values) {
      const argv = [
        ...positionals,
        ...options.flatMap((o) => [o.length === 1 ? `-${o}` : `--${o}`, value]),
      ];
      const args = parse(build, argv);
      for (const option of options) {
        assertEquals(args[option], value, `${name} ${option} ${value}`);
      }
    }
  }
});

Deno.test("workflow and verify-segments keep numeric-looking positionals as strings", () => {
  assertEquals(parse(workflowArgs, ["2026.10"])._, ["2026.10"]);
  assertEquals(parse(verifySegmentsArgs, ["1.0", "0.50", "007"])._, [
    "1.0",
    "0.50",
    "007",
  ]);
});

Deno.test("options declared as numbers are still numbers", () => {
  assertEquals(parse(estimateArgs, ["-p", "a", "-r", "7.5"]).rateLimit, 7.5);
  assertEquals(parse(migrateArgs, ["--concurrency", "4"]).concurrency, 4);
});
