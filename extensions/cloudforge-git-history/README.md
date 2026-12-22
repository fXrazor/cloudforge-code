# CloudForge Git History

Line and file blame, file and line history, commits, branches, remotes, stashes, tags, comparisons and an interactive rebase editor, built into CloudForge.

It is based on [GitLens 11.7.0](https://github.com/gitkraken/vscode-gitlens/tree/v11.7.0) (commit `2d3dd058e21bedeffe9ff9e1209c1aec616a5971`), copyright (c) 2016-2021 Eric Amodio, under the MIT licence in `LICENSE.txt`. GitLens is a trademark of its owner. CloudForge is not affiliated with GitLens or GitKraken.

## Why this version

11.7.0 is the last release whose whole source is MIT. From 12.0.0, GitLens contains folders under a separate licence that forbids copying and distributing them, so a newer version cannot be shipped inside CloudForge. Do not copy code from 12.0.0 or later into this folder. People can still install the current GitLens themselves: this extension then stands aside.

## What CloudForge changed

- Name, icon and visible text. Command, setting and view ids are still `gitlens.*`, so existing key bindings and settings work.
- No welcome page, what's new messages, promotions or web settings page. Settings open in the Settings editor.
- Author pictures from gravatar.com are off (`gitlens.gravatars.enabled`), because that sends a hash of each author's email address.
- Builds with the repository's esbuild scripts and current typings. The extension bundle must keep the `es2019` target: some views set fields from a base class constructor and break with native class fields.
- The interactive rebase page has a content security policy and escapes commit text.
