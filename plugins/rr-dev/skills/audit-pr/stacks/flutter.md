---
name: Flutter
detect: pubspec.yaml
---

# Flutter

Used when the pull request's tree has a `pubspec.yaml` at its root.

## Default commands

Used only when the repository's `REVIEW.md` has no `## Verification` section, and only when the
audit is allowed to run commands at all (`tests=local`, or `tests=ask` after a yes).

With `.fvmrc` in the repository root:

```bash
fvm flutter pub get
fvm flutter analyze
fvm flutter test --reporter compact
```

Without `.fvmrc`, the same commands without the `fvm` prefix.

If `pubspec.yaml` lists `build_runner`, run the generator after `pub get`:

```bash
fvm dart run build_runner build --delete-conflicting-outputs
```

## Traps

- With `.fvmrc` present, never fall back to the `flutter` on `PATH`. It may be another version, and
  its result says nothing about the pull request.
- If `fvm` is not found, look for its path in the instructions of this machine (`CLAUDE.local.md` or
  the user's `CLAUDE.md`). If it is not there, report the exact error and count the tests as not run.
- Generated files (`*.g.dart`, `*.freezed.dart`, `*.config.dart`) are often not versioned. Their
  absence from the snapshot is not a finding.
- `flutter test` exits with an error when there is no `test/` directory. That is missing coverage,
  not a failing test.
