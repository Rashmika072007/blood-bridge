
const express = require("express");
const Hospital = require("../models/Hospital");

const router = express.Router();

// Search hospitals by name, address, or city
router.get("/", async (req, res) => {
  try {
    const { search = "", city = "" } = req.query;
    const filter = {};

    if (search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { address: { $regex: escaped, $options: "i" } },
        { city: { $regex: escaped, $options: "i" } },
      ];
    }

    if (city.trim()) {
      const escapedCity = city.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.city = { $regex: escapedCity, $options: "i" };
    }

    const hospitals = await Hospital.find(filter)
      .sort({ name: 1 })
      .limit(100)
      .lean();

    res.json({
      success: true,
      count: hospitals.length,
      hospitals,
    });
  } catch (error) {
    console.error("Hospital search error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to load hospitals.",
    });
  }
});

module.exports = router;
