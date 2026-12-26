set -eu
temp=$(mktemp -d)
npm pack ./packages/core ./packages/cli ./packages/mcp --pack-destination "$temp"
cd "$temp"
npm install --ignore-scripts ./*.tgz
git init
./node_modules/.bin/gitrescue scan --json
node --input-type=module -e "import {createGitRescue} from '@gitrescue/core'; console.log(createGitRescue().scan())"
test -x ./node_modules/.bin/gitrescue-mcp
