#!/bin/bash
set -euo pipefail

# Merge setup must not blindly reconcile the external database schema.
# The API workflow applies the project's idempotent startup migrations.
# Deliberate development schema pushes remain an explicit, separate command.
CI=true pnpm install --frozen-lockfile --prefer-offline --prod=false
pnpm run typecheck:libs
