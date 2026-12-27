set -eu
docker run --rm -v "$PWD:/src:ro" music-web-check:local sh -ec 'mkdir /test; cd /test; cp -r /src/plugins /src/tests /src/*.ts /src/*.json .; npm ci --no-audit --no-fund; timeout 25 node tests/web.mjs'
