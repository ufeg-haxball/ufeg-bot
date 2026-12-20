const RED = 1;
const BLUE = 2;

function slot(key, role, x, y, kickoffX, kickoffY) {
  return Object.freeze({ key, role, position: Object.freeze({ x, y }),
    kickoffPosition: Object.freeze({ x: kickoffX, y: kickoffY }) });
}

module.exports = Object.freeze({
  id: "2-3-1",
  name: "2-3-1",
  outfield: Object.freeze({ defenders: 2, midfielders: 3, forwards: 1 }),
  teams: Object.freeze({
    [RED]: Object.freeze([
      slot("st", "forward", -373, -121, -260, 0),
      slot("ml", "midfielder", -463, -30, -500, -320),
      slot("mc", "midfielder", -373, -30, -500, 0),
      slot("mr", "midfielder", -283, -30, -500, 320),
      slot("dl", "defender", -423, 70, -800, -220),
      slot("dr", "defender", -323, 70, -800, 220),
      slot("gk", "goalkeeper", -373, 159, -1050, 0),
    ]),
    [BLUE]: Object.freeze([
      slot("st", "forward", 376, -120, 260, 0),
      slot("ml", "midfielder", 286, -30, 500, 320),
      slot("mc", "midfielder", 376, -30, 500, 0),
      slot("mr", "midfielder", 466, -30, 500, -320),
      slot("dl", "defender", 326, 70, 800, 220),
      slot("dr", "defender", 426, 70, 800, -220),
      slot("gk", "goalkeeper", 376, 160, 1050, 0),
    ]),
  }),
  // Display positions reserved for the future Best 7 lineup.
  bestSeven: Object.freeze([
    ["st", "forward", 0, -120],
    ["ml", "midfielder", -90, -30],
    ["mc", "midfielder", 0, -30],
    ["mr", "midfielder", 90, -30],
    ["dl", "defender", -50, 70],
    ["dr", "defender", 50, 70],
    ["gk", "goalkeeper", 0, 160],
  ].map(([key, role, x, y]) => Object.freeze({
    key, role, position: Object.freeze({ x, y }),
  }))),
});
