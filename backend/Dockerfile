ARG OFFICIAL_IMAGE_REGISTRY=
FROM ${OFFICIAL_IMAGE_REGISTRY}eclipse-temurin:21.0.10_7-jdk-jammy AS build
WORKDIR /src
COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -ntp dependency:go-offline
COPY backend/src src
COPY tests/fixtures/neo-trip.json /tests/fixtures/neo-trip.json
COPY frontend/public/data/cine-v1.json /frontend/public/data/cine-v1.json
COPY test/content-data/ /test/content-data/
RUN ./mvnw -B -ntp package

FROM ${OFFICIAL_IMAGE_REGISTRY}eclipse-temurin:21.0.10_7-jre-jammy
WORKDIR /app
RUN useradd --create-home app && mkdir -p /content && chown app:app /content
COPY --from=build /src/target/neocraft.jar /app/app.jar
USER app
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]

