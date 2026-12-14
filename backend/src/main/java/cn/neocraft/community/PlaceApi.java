package cn.neocraft.community;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/places")
public class PlaceApi {
    private final Places places;
    private final Members members;

    public PlaceApi(Places places, Members members) {
        this.places = places;
        this.members = members;
    }

    @GetMapping
    ResponseEntity<Places.Search> find(@RequestParam String q, HttpServletRequest request) {
        members.require(request);
        members.limit(request, "places", 100);
        return PostApi.fresh(places.find(q));
    }

    @GetMapping("/reverse")
    ResponseEntity<PostData.Location> reverse(@RequestParam double lon, @RequestParam double lat, HttpServletRequest request) {
        members.require(request);
        members.limit(request, "places", 100);
        return PostApi.fresh(places.reverse(lon, lat));
    }
}
