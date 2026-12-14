# The exporter: Node 22 on Amazon Linux 2023 (the Lambda base image), a static ffmpeg, and Chromium from @sparticuz/chromium, which
# unpacks itself into /tmp when the function starts.
FROM public.ecr.aws/lambda/nodejs:22

RUN dnf install -y tar xz && dnf clean all
RUN curl -fsSL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz \
  | tar -xJ --strip-components=1 -C /usr/local/bin --wildcards '*/ffmpeg' \
  && /usr/local/bin/ffmpeg -version | head -n 1

COPY package.json package-lock.json* ${LAMBDA_TASK_ROOT}/
RUN npm install --omit=dev --no-audit --no-fund

COPY src ${LAMBDA_TASK_ROOT}/src
CMD ["src/lambda.handler"]