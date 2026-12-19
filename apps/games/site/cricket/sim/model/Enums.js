import { makeEnum } from "../core/Enum.js";

export const MatchFormat = makeEnum("T20", "ODI", "Test");

export const PlayerRole = makeEnum("Batter", "WicketKeeper", "AllRounder", "Bowler");

export const Handedness = makeEnum("Right", "Left");

export const BowlerType = makeEnum(
  "None",
  "Fast",
  "FastMedium",
  "Medium",
  "OffSpin",
  "LeftArmOrthodox",
  "LegSpin",
  "LeftArmWrist",
);

export const DeliveryType = makeEnum(
  // Pace / medium
  "Stock",
  "Outswinger",
  "Inswinger",
  "ReverseSwing",
  "OffCutter",
  "LegCutter",
  "SlowerBall",
  "KnuckleBall",
  "Yorker",
  "WideYorker",
  "Bouncer",
  "WobbleSeam",
  // Finger spin
  "OffBreak",
  "ArmBall",
  "Doosra",
  "CarromBall",
  // Wrist spin
  "LegBreak",
  "Googly",
  "Flipper",
  "Slider",
  // Any spinner
  "TopSpinner",
);

export const BowlingSide = makeEnum("OverTheWicket", "RoundTheWicket");

export const CreasePosition = makeEnum("Close", "Normal", "Wide");

export const ExtraType = makeEnum("None", "Wide", "NoBall", "Bye", "LegBye");

export const DismissalType = makeEnum(
  "None",
  "Bowled",
  "Caught",
  "Lbw",
  "RunOut",
  "Stumped",
  "HitWicket",
  "ObstructingTheField",
  "HitTheBallTwice",
  "TimedOut",
  "RetiredOut",
);

export const ShotType = makeEnum(
  "Leave",
  "ForwardDefence",
  "BackDefence",
  "StraightDrive",
  "CoverDrive",
  "OffDrive",
  "OnDrive",
  "SquareDrive",
  "SquareCut",
  "LateCut",
  "UpperCut",
  "Pull",
  "Hook",
  "Flick",
  "Glance",
  "Sweep",
  "SlogSweep",
  "ReverseSweep",
  "Paddle",
  "Ramp",
  "SwitchHit",
  "Slog",
  "InsideOut",
  "Helicopter",
  "Steer",
);

export const Footwork = makeEnum("Auto", "Front", "Back", "Advance");

export const TimingGrade = makeEnum("VeryEarly", "Early", "Good", "Perfect", "Late", "VeryLate", "Missed");

export const ContactQuality = makeEnum("Middle", "InsideEdge", "OutsideEdge", "TopEdge", "BottomEdge", "Pad", "Body", "Miss");

export const PitchType = makeEnum("Balanced", "Green", "Flat", "Dusty", "Cracked");

export const BallCondition = makeEnum("New", "Worn", "Old");
