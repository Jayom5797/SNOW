FROM public.ecr.aws/lambda/nodejs:22

# Install static FFmpeg / ffprobe binary for H.264 MP4 muxing & validation
RUN dnf install -y tar xz && \
    curl -fsSL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz -o /tmp/ffmpeg.tar.xz && \
    tar -xf /tmp/ffmpeg.tar.xz -C /tmp && \
    cp /tmp/ffmpeg-*-amd64-static/ffmpeg /usr/local/bin/ffmpeg && \
    cp /tmp/ffmpeg-*-amd64-static/ffprobe /usr/local/bin/ffprobe && \
    chmod +x /usr/local/bin/ffmpeg /usr/local/bin/ffprobe && \
    rm -rf /tmp/ffmpeg* && \
    dnf clean all

COPY handler.mjs ${LAMBDA_TASK_ROOT}/

CMD ["handler.handler"]
