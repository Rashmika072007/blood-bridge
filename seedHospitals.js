
require("dotenv").config();
const mongoose = require("mongoose");
const Hospital = require("./models/Hospital");

const hospitals = [
  {
    name: "Apollo Hospitals",
    address: "Jubilee Hills, Hyderabad, Telangana",
    city: "Hyderabad",
    contact: "1860-500-1066",
    website: "https://www.apollohospitals.com",
  },
  {
    name: "Yashoda Hospitals",
    address: "Somajiguda, Hyderabad, Telangana",
    city: "Hyderabad",
    contact: "040-4567-4567",
    website: "https://www.yashodahospitals.com",
  },
  {
    name: "KIMS Hospitals",
    address: "Minister Road, Secunderabad, Telangana",
    city: "Hyderabad",
    contact: "040-4488-5000",
    website: "https://www.kimshospitals.com",
  },
];

async function seedHospitals() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    // Avoid inserting duplicates when this script is run again.
    for (const hospital of hospitals) {
      await Hospital.updateOne(
        { name: hospital.name, city: hospital.city },
        { $set: hospital },
        { upsert: true, runValidators: true }
      );
    }

    console.log("Hospital records added successfully!");
  } catch (error) {
    console.error("Could not add hospitals:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedHospitals();
