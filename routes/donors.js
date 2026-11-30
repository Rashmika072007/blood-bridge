
const express = require("express");
const Donor = require("../models/Donor");

const router = express.Router();

const validBloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const validRadii = [5, 10, 15, 20];

// Nominatim request queue to respect its public service rate limit.
let geocodeQueue = Promise.resolve();
let lastGeocodeTime = 0;

function geocodeLocation(query) {
  const request = geocodeQueue.then(async () => {
    const elapsed = Date.now() - lastGeocodeTime;
    const waitTime = Math.max(0, 1100 - elapsed);

    if (waitTime > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }

    const searchQuery = `${query}, Hyderabad, Telangana, India`;

    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "in");
    url.searchParams.set("q", searchQuery);

    const response = await fetch(url, {
      headers: {
        "User-Agent": "BloodBridge/1.0 (donor location search)",
        "Accept-Language": "en",
      },
    });

    lastGeocodeTime = Date.now();

    if (!response.ok) {
      throw new Error("Location service is temporarily unavailable.");
    }

    const results = await response.json();

    if (!results.length) {
      throw new Error("Location not found. Please try another locality or landmark.");
    }

    return {
      latitude: Number(results[0].lat),
      longitude: Number(results[0].lon),
      displayName: results[0].display_name,
    };
  });

  geocodeQueue = request.catch(() => {});
  return request;
}

// Convert a locality or landmark into coordinates.
router.get("/geocode", async (req, res) => {
  try {
    const query = String(req.query.query || "").trim();

    if (!query || query.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid locality or landmark.",
      });
    }

    const location = await geocodeLocation(query);

    res.json({
      success: true,
      location,
    });
  } catch (error) {
    console.error("Geocoding error:", error.message);

    res.status(503).json({
      success: false,
      message: error.message || "Unable to find this location.",
    });
  }
});

// Search available donors by blood group and location.
router.get("/", async (req, res) => {
  try {
    const { bloodGroup, city, latitude, longitude, radiusKm } = req.query;

    const filter = { available: true };

    if (bloodGroup && bloodGroup.toLowerCase() !== "all") {
      if (!validBloodGroups.includes(bloodGroup)) {
        return res.status(400).json({
          success: false,
          message: "Invalid blood group.",
        });
      }

      filter.bloodGroup = bloodGroup;
    }

    const hasLatitude = latitude !== undefined;
    const hasLongitude = longitude !== undefined;

    if (hasLatitude !== hasLongitude) {
      return res.status(400).json({
        success: false,
        message: "Provide both latitude and longitude.",
      });
    }

    if (hasLatitude && hasLongitude) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      const radius = Number(radiusKm);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180 ||
        !validRadii.includes(radius)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid coordinates or radius. Choose 5, 10, 15, or 20 km.",
        });
      }

      filter.location = {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [lng, lat],
          },
          $maxDistance: radius * 1000,
        },
      };
    } else if (city && city.trim()) {
      const cityName = city.trim().split(",")[0].trim();
      const escapedCity = cityName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.city = {
        $regex: escapedCity,
        $options: "i",
      };
    }

    const donors = await Donor.find(filter)
      .select("name bloodGroup city available location")
      .limit(50)
      .lean();

    let results = donors;

    if (hasLatitude && hasLongitude) {
      const lat = Number(latitude);
      const lng = Number(longitude);

      const toRadians = (degrees) => (degrees * Math.PI) / 180;
      const earthRadiusKm = 6371;

      results = donors.map((donor) => {
        if (!donor.location?.coordinates) return donor;

        const [donorLng, donorLat] = donor.location.coordinates;

        const dLat = toRadians(donorLat - lat);
        const dLng = toRadians(donorLng - lng);

        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(toRadians(lat)) *
            Math.cos(toRadians(donorLat)) *
            Math.sin(dLng / 2) ** 2;

        const distanceKm =
          2 *
          earthRadiusKm *
          Math.atan2(
            Math.sqrt(a),
            Math.sqrt(Math.max(0, 1 - a))
          );

        return {
          ...donor,
          distanceKm: Number(distanceKm.toFixed(2)),
        };
      });
    }

    res.json({
      success: true,
      count: results.length,
      donors: results,
    });
  } catch (error) {
    console.error("Donor search error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to search donors.",
    });
  }
});

// Register a donor.
router.post("/", async (req, res) => {
  try {
    const {
      name,
      bloodGroup,
      city,
      contact,
      consent,
      latitude,
      longitude,
    } = req.body;

    if (!consent) {
      return res.status(400).json({
        success: false,
        message: "Please provide consent before registering.",
      });
    }

    if (
      typeof name !== "string" ||
      typeof city !== "string" ||
      typeof contact !== "string" ||
      !name.trim() ||
      !city.trim() ||
      !contact.trim() ||
      name.trim().length > 100 ||
      city.trim().length > 100 ||
      contact.trim().length > 30 ||
      !validBloodGroups.includes(bloodGroup)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid name, blood group, city, and contact.",
      });
    }

    const hasLatitude =
      latitude !== undefined && latitude !== null && latitude !== "";

    const hasLongitude =
      longitude !== undefined && longitude !== null && longitude !== "";

    if (!hasLatitude || !hasLongitude) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid donor location.",
      });
    }

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid latitude or longitude.",
      });
    }

    const location = {
      type: "Point",
      coordinates: [lng, lat],
    };

    const donor = await Donor.create({
      name: name.trim(),
      bloodGroup,
      city: city.trim(),
      contact: contact.trim(),
      available: true,
      location,
    });

    res.status(201).json({
      success: true,
      message: "Donor registered successfully.",
      donor: {
        _id: donor._id,
        name: donor.name,
        bloodGroup: donor.bloodGroup,
        city: donor.city,
        available: donor.available,
        location: donor.location,
      },
    });
  } catch (error) {
    console.error("Donor registration error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to register donor.",
    });
  }
});

module.exports = router;
