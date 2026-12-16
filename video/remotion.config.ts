import { Config } from "@remotion/cli/config";

// JPEG frames are smaller and faster for a video of text, diagrams and pictures. The code scene draws its own colours, so nothing
// here needs a transparent background.
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
Config.setDefaultPremountInSeconds(1);
