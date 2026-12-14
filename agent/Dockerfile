ARG OFFICIAL_IMAGE_REGISTRY=
FROM ${OFFICIAL_IMAGE_REGISTRY}python:3.13.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY agent/requirements.lock ./
RUN pip install --no-cache-dir --no-deps -r requirements.lock
COPY agent/guide_agent ./guide_agent
RUN useradd --create-home agent
USER agent
EXPOSE 8000
CMD ["uvicorn", "guide_agent.main:app", "--host", "0.0.0.0", "--port", "8000"]

