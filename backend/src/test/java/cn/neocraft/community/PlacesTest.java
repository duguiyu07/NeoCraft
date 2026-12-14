package cn.neocraft.community;

import cn.neocraft.content.ContentService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

@EnabledIfEnvironmentVariable(named = "RUN_SERVICE_IT", matches = "1")
class PlacesTest {
    @Test
    void searchAndReverseUsePhotonCoordinatesAndAdministrativeRegions() throws IOException {
        var requests = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api", request -> {
            requests.incrementAndGet();
            answer(request, request.getRequestURI().getRawQuery().contains("Singapore") ? """
                    {"features":[{"geometry":{"coordinates":[103.8525,1.2903]},"properties":{
                    "name":"National Gallery Singapore","city":"Singapore","countrycode":"SG"}}]}
                    """ : """
                    {"features":[{"geometry":{"coordinates":[120.13,30.26]},"properties":{
                    "name":"西湖","state":"浙江省","city":"杭州市","district":"西湖区","countrycode":"CN"}}]}
                    """);
        });
        server.createContext("/reverse", request -> answer(request, """
                {"features":[{"geometry":{"coordinates":[120.13,30.26]},"properties":{
                "name":"西湖区","state":"浙江省","city":"杭州市","district":"西湖区","countrycode":"CN"}}]}
                """));
        server.start();
        try {
            var endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
            var content = mock(ContentService.class);
            var json = new ObjectMapper();
            var clock = Clock.fixed(Instant.EPOCH, ZoneOffset.UTC);
            var places = new Places(content, json, clock, endpoint);
            var westLake = places.find("杭州西湖").items().getFirst();
            assertEquals(120.13, westLake.longitude());
            assertEquals(new PostData.Region("cn", "浙江", "杭州", "西湖"), westLake.region());
            assertTrue(places.find("杭州西湖").online());
            assertEquals(1, requests.get());
            var singapore = new Places(content, json, clock, endpoint).find("National Gallery Singapore").items().getFirst();
            assertEquals(103.8525, singapore.longitude());
            assertEquals("sg", singapore.region().country());
            var clicked = new Places(content, json, clock, endpoint).reverse(120.1347, 30.2635);
            assertEquals(120.1347, clicked.longitude());
            assertEquals(30.2635, clicked.latitude());
            assertEquals("西湖", clicked.region().district());
        } finally {
            server.stop(0);
        }
    }

    private static void answer(HttpExchange request, String body) throws IOException {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        request.getResponseHeaders().set("Content-Type", "application/json");
        request.sendResponseHeaders(200, data.length);
        try (var output = request.getResponseBody()) {
            output.write(data);
        }
    }
}
