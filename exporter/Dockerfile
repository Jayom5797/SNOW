# The exporter: Node 24 on Debian bookworm, run on Lambda through the Lambda runtime client.
# Why not the Amazon Linux base image: Remotion's renderer needs glibc 2.35 or newer and Amazon Linux 2023 has 2.34 (checked in the
# built image: "GLIBC_2.35 not found"). Debian bookworm has 2.36.
# Build context: the repository root (see .dockerignore). The video package re-uses shared/ and frontend/src/lib by relative paths,
# so the same folder layout is kept under /opt.
FROM node:24-bookworm-slim
# Chrome Headless Shell's libraries (from Remotion's Docker guide), the tools the Lambda runtime client is built with, and a static
# ffmpeg for the fallback that draws the public page (EXPORT_ENGINE=auto).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl xz-utils unzip g++ make cmake autoconf automake libtool libcurl4-openssl-dev python3 \
    libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 libxkbcommon-dev libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
  && rm -rf /var/lib/apt/lists/*
# Remotion starts Chrome through setpriv whenever that program exists. Lambda's sandbox refuses it ("setpriv: keep process capabilities failed:
# Operation not permitted", seen on preview 2026-12-16), so the image does not have it and Remotion starts Chrome directly.
RUN rm -f "$(command -v setpriv)" && ! command -v setpriv
RUN curl -fsSL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz \
  | tar -xJ --strip-components=1 -C /usr/local/bin --wildcards '*/ffmpeg' \
  && /usr/local/bin/ffmpeg -version | head -n 1
ENV LAMBDA_TASK_ROOT=/var/task
WORKDIR ${LAMBDA_TASK_ROOT}
# The exporter's own packages (the Remotion renderer, the Data API client, the S3 client, Chromium for the page renderer, Code Hike's
# highlighter) and the Lambda runtime client. Then the browser Remotion draws with.
COPY exporter/package.json exporter/package-lock.json* ${LAMBDA_TASK_ROOT}/
RUN npm install --omit=dev --no-audit --no-fund && npm install aws-lambda-ric@4.0.2 --no-save --no-audit --no-fund \
  && node -e "import('@remotion/renderer').then((r) => r.ensureBrowser()).then(() => console.log('browser ready'))" \
  && chmod -R a+rX ${LAMBDA_TASK_ROOT}/node_modules
# The video package, then its build products: the page that runs a designed scene in a sandboxed iframe (scripts/build-sandbox.mjs, which
# lands inside the Remotion bundle), the Remotion bundle (the page the browser draws) and one Node file with the
# parts the exporter calls (turning a published tour into the video's input, preparing the code colours).
COPY shared /opt/shared
COPY frontend/src/lib /opt/frontend/src/lib
COPY video /opt/video
RUN cd /opt/video \
  && npm install --no-audit --no-fund \
  && node scripts/build-sandbox.mjs \
  && npx remotion bundle src/entry.ts --out-dir=/opt/bundle \
  && npx esbuild src/node.ts --bundle --platform=node --format=esm --external:@code-hike/lighter --outfile=${LAMBDA_TASK_ROOT}/src/video-node.mjs \
  && rm -rf /opt/video/node_modules \
  && chmod -R a+rX /opt/bundle
# The scene checker (src/check-scene.mjs) imports ../../shared/scene-code.js, which from /var/task/src is /var/shared. It is a plain ES module.
COPY shared/scene-code.js /var/shared/scene-code.js
COPY shared/props.js /var/shared/props.js
RUN echo '{"type":"module"}' > /var/shared/package.json
COPY exporter/src ${LAMBDA_TASK_ROOT}/src
# Lambda runs the function as an unprivileged user with only /tmp writable.
ENV HOME=/tmp
ENTRYPOINT ["/usr/local/bin/node", "/var/task/node_modules/aws-lambda-ric/index.mjs"]
CMD ["src/lambda.handler"]
