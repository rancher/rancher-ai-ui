# rancher-ai-ui

The Rancher AI UI extension adds an AI-powered chat assistant directly into the Rancher Dashboard.

It helps users interact with clusters and workloads using conversational queries and suggested actions — improving discoverability, troubleshooting, and automation.

It also adds direct links in the Rancher UI to the Chat, available on resource lists, resource detail pages and the global navigation — making it quick to start a conversation about any cluster object or action.

Key features
- Conversational assistant integrated into Rancher UI
- Actionable suggestions and templates to speed common workflows
- Support for configurable LLM backends (local or remote)

## Running for Development
This is what you probably want to get started.
```bash
# Install dependencies
yarn install

# For development, serve with hot reload at https://localhost:8005
# using the endpoint for your Rancher API
API=https://your-rancher yarn dev
# or put the variable into a .env file
# Goto https://localhost:8005
```

## Updating @shell package
This is about updating the @shell package which is the base from rancher/dashboard
```bash
# Update
yarn create @rancher/update
```

## Building the extension for production
Bump the app version on `package.json` file, then run:
```bash
# Build for production
./scripts/publish -g 
# add flag -f if you need to overwrite an existing version


# If you need to test the built extension
yarn serve-pkgs
```

## Developers

#### Bumping a new version

Set the same `version` in the root [package.json](package.json) and in the extension's [package.json](pkg/rancher-ai-ui/package.json). The catalog release compares the release tag with the root `version` and fails with "release tag doesn't match catalog tag" if only the extension one is bumped.

The extension's [package.json](pkg/rancher-ai-ui/package.json) also holds the other versions the release depends on. Update them together:

```json
{
  "version": "1.2.0",
  "docsVersion": "1.2.0"
}
```

- `version`, the extension version: it is also used to load the remote assets from the `rancher-ai-ui-<version>` tag.
- `docsVersion`, the documentation version linked from the UI (e.g. `https://documentation.suse.com/cloudnative/rancher-ai/<docsVersion>/en/...`). Set it to a published documentation version, or `latest`.

## E2E tests

Cypress end-to-end tests, how to run them locally against a Rancher instance and how CI splits them
into parallel groups are described in [cypress/README.md](cypress/README.md).

License
=======
Check Rancher AI UI Apache License details [here](LICENSE)
