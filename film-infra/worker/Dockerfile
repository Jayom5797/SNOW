# Snow film worker image. Built in AWS CodeBuild (no Docker on the owner's PC).
# Microsoft's Playwright image brings Node and Chromium. The tag must match playwright-core in package.json.
# Kiro CLI is installed for the tasks that hold a Kiro key. The capture task uses the same image without one.
FROM mcr.microsoft.com/playwright:v1.66.0-noble

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl unzip ca-certificates ffmpeg fonts-inter fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

USER pwuser
ENV HOME=/home/pwuser
ENV PATH=/home/pwuser/.local/bin:$PATH

# The installer checks the package against a published SHA-256 before installing (script read on 1 Jan 2027).
# It needs glibc 2.34 or newer; Ubuntu noble has 2.39.
RUN curl -fsSL https://cli.kiro.dev/install | bash -s -- --no-modify-path --force \
 && kiro-cli --version

COPY --chown=pwuser:pwuser *.mjs ./
# The film engine is kept in public/film-engine/ so the site can show the same drawing; the build script copies it here.
COPY --chown=pwuser:pwuser engine.js ./
# diagram-design references (MIT, see diagram-design/LICENSE): read as prompt text by the diagram artist, never run
COPY --chown=pwuser:pwuser diagram-design ./diagram-design
# Snow skills for designed scenes (catalog and guides), read as prompt text by the scene artist, never run
COPY --chown=pwuser:pwuser skills ./skills
ENV NODE_OPTIONS=--no-warnings
CMD ["node", "worker.mjs"]
