# StormPath platform workflow — one app, two shells

Updated: 2026-12-02

This is the operating agreement for working on StormPath as **one product** with separate iOS and Android platform shells. Its purpose is to prevent the two development chats from colliding while keeping the codebase from silently splitting into two forks.

## Workspace map

| Workstream | GitHub repo | Branch | Local Forge folder |
| --- | --- | --- | --- |
| iOS / master / live product | `aaronpeck77/StormPath` | `master` | `C:\Users\ACCESS\Documents\TestDrive\StormPath-iOS` |
| Android development | `aaronpeck77/StormPath` | `android/scaffold` | `C:\Users\ACCESS\Documents\TestDrive\StormPath-Android` |
| Old transition/backup folder | local only | mixed/stale | `C:\Users\ACCESS\Documents\TestDrive\StormPath` |

Rules:

- Always verify the folder and branch before editing.
- Do not use the old transition/backup folder for new work unless Bill explicitly says so.
- Do not edit the other workstream's local checkout except for a cross-cutting setup task Bill has explicitly approved.
- There is only one canonical GitHub repository. The temporary `StormPath-Android` mirror repository is deprecated.

## Mental model

StormPath is one shared product with thin platform shells:

- The shared product is mostly the web app in `web/src`: routing, weather, trip logic, settings, React UI, and shared Capacitor behavior.
- The iOS shell is `web/ios`, Swift/native plugins, CarPlay, TestFlight, and App Store configuration.
- The Android shell is `web/android`, Kotlin/native plugins, Android permissions/services, emulator/device testing, and Play configuration.

Most Android shell work should not require iOS knowledge. Most iOS shell work should not require Android knowledge. Shared web work is the important exception.

## Ownership boundaries

### Android-owned unless Bill says otherwise

- `web/android/**`
- `.github/workflows/android-build.yml`
- `web/RUN_ANDROID*.bat`
- Android docs such as `docs/ANDROID_HANDOFF.md` and `docs/ANDROID_PLAY_CONSOLE_WORKSHEET.md`
- Kotlin/Java/Android-specific implementation files under `web/plugins/**/android/**`
- Google Play, AdMob Android, Android RevenueCat, Android signing, emulator, and Android device work

### iOS/master-owned unless Bill says otherwise

- `web/ios/**`
- Swift/iOS-specific implementation files under plugins
- CarPlay, TestFlight, App Store Connect, Apple signing, and iPhone/iPad behavior
- iOS deployment workflows and release decisions
- The live `master` branch

### Shared — use extra care

- `web/src/**`
- `web/package.json` and lockfiles
- Capacitor versions/config shared by both platforms
- Plugin API contracts and web-side bridge wrappers, even when platform implementations are separate
- `web/public/**`, `web/netlify/functions/**`, `netlify.toml`, and other hosted-site infrastructure
- Any workflow or build file used by more than one platform

## Shared-code rules

1. Before editing shared code, ask: **would this change iOS behavior too?** If yes, treat it as a shared change, not a platform-local change.
2. Keep platform-specific behavior behind explicit platform checks or platform-specific files whenever practical.
3. Do not casually reformat or refactor shared files while doing platform work; that creates needless merge conflicts.
4. If a commit touches shared code, include `[shared]` in the commit message or clearly call it out in the final report.
5. If a shared fix is needed on both branches, do not assume the other branch has it. Say so explicitly and stop for Bill's decision before cherry-picking, merging, or rebasing.
6. Do not merge `master` into `android/scaffold`, merge `android/scaffold` into `master`, rebase, or cherry-pick across branches unless Bill explicitly asks.
7. `master` is the live iOS/product track. Until Android is release-active, iOS stability wins conflicts unless Bill says otherwise.

## Session-start checklist for agents

Before editing, every agent should run or mentally verify:

```bash
pwd
git branch --show-current
git status --short
git log --oneline -5
```

Then confirm:

- iOS work is in `StormPath-iOS` on `master`.
- Android work is in `StormPath-Android` on `android/scaffold`.
- There are no unrelated uncommitted changes that might be accidentally committed.
- The task is platform-local or shared. If shared, the final report must say so.

When cross-branch awareness matters, inspect git directly instead of asking Bill to narrate it:

```bash
git fetch origin
git log --oneline origin/master..origin/android/scaffold
git log --oneline origin/android/scaffold..origin/master
git diff --stat origin/master...origin/android/scaffold
```

Bill should not be the synchronization mechanism.

## Sync/merge protocol

`android/scaffold` is a temporary working/integration branch, not a permanent product fork. The long-term goal is for `master` to contain both platform shells safely.

Until then:

1. Keep Android development incremental and isolated.
2. Keep iOS production work on `master`.
3. Use deliberate sync checkpoints rather than constant casual merging.
4. A sync checkpoint requires Bill's explicit approval because it can affect the live iOS track.
5. At a sync checkpoint, inspect both directions of the branch difference, run the deterministic web suite, and build the relevant platform targets before and after integration.
6. Android shell files that do not affect iOS can eventually be integrated into `master` in small pieces. Shared web behavior requires more caution and platform gating.

## Commit and CI conventions

- Do not push unless Bill explicitly asks.
- Use `[skip ci]` for documentation-only commits when no Netlify deploy is needed.
- Netlify also respects `[skip ci]` / `[skip netlify]`; do not use those tokens when a `web/public/` change must deploy.
- If a `web/public/` change must deploy to Netlify but GitHub Actions should not run, use `[skip actions]`; GitHub recognizes it, while Netlify's documented skip tokens are `[skip ci]` and `[skip netlify]`.
- Do not trigger TestFlight, Netlify, Play, App Store, or production deploys unless Bill asks.
- Never commit `.env`, keystores, passwords, service-account JSON, or signing secrets.

## What Bill should not have to do

Bill should not have to manually keep the two chats caught up. Agents should use this document, git history, branch diffs, and platform handoff docs. If an agent cannot tell whether a change is shared or platform-local, it should stop and ask a focused question rather than guessing.

The only thing Bill should need to decide is whether a cross-branch sync, merge, deploy, or release should happen.
