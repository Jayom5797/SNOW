# Snow film worker image. Built in AWS CodeBuild (no Docker on the owner's PC).
# Phase 1 holds only Node and Kiro CLI. Chromium and ffmpeg are added in the phases that need them.
FROM public.ecr.aws/docker/library/node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl unzip ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --shell /bin/bash worker
USER worker
ENV HOME=/home/worker
ENV PATH=/home/worker/.local/bin:$PATH

# The installer checks the package against a published SHA-256 before installing (script read on 1 Jan 2027).
# It needs glibc 2.34 or newer; this base image has glibc 2.36.
RUN curl -fsSL https://cli.kiro.dev/install | bash -s -- --no-modify-path --force \
 && kiro-cli --version

WORKDIR /app
COPY --chown=worker:worker worker.mjs probe.mjs ./
CMD ["node", "worker.mjs"]
