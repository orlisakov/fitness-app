const mongoose = require("mongoose");

const normalizeMeasurementValue = require("./measurementValue");
const valueField = (numericValidator = () => true) => ({
  type: mongoose.Schema.Types.Mixed,
  set: normalizeMeasurementValue,
  validate: {
    validator: (value) => value == null ||
      (typeof value === "string" && value.length <= 200) ||
      (typeof value === "number" && Number.isFinite(value) && numericValidator(value)),
    message: "ערך מדידה לא תקין",
  },
});

const measurementSchema = new mongoose.Schema(
  {
    traineeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    date: { type: String, required: true },
    AbdominalCircumference: valueField(),
    BelowNavelCircumference: valueField(),
    TopCircumference: valueField(),
    ButtockCircumference: valueField(),
    BodyWeight: valueField(),
    BodyFatPercentage: valueField((value) => value >= 0 && value <= 100),
    RMR: valueField((value) => Number.isInteger(value) && value >= 1),
    ArmCircumference: valueField(),
    imagePaths: {
      type: [String],
      default: [], // תמיד נחזיר מערך
      validate: [(arr) => arr.length <= 3, "3 תמונות"],
    },
    imagePath: { type: String },
  },
  {
    timestamps: true,
  },
);

module.exports = mongoose.model("Measurement", measurementSchema);

