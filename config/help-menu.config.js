// The menu mirrors the planned room-command groups. A command name is attached
// to the registry only when its handler already exists; other entries remain
// visible as documented commands without pretending they are implemented.
const HELP_CATEGORIES = Object.freeze([
  {
    id: 1,
    titleKey: "help.account",
    commands: [
      { name: "kayıt", usage: "!kayıt + ŞİFRE", usageEn: "!register + PASSWORD", textKey: "help.command.register" },
      { name: "giriş", usage: "!giriş + ŞİFRE", usageEn: "!login + PASSWORD", textKey: "help.command.login" },
      { name: "changepassword", usage: "!şifredeğiş + ŞİFRE", usageEn: "!changepassword + PASSWORD", textKey: "help.command.passwordChange" },
      { name: "forgotpassword", usage: "!şifremiunuttum", usageEn: "!forgotpassword", textKey: "help.command.passwordRecovery" },
      { name: "tr", usage: "!tr veya !en", usageEn: "!tr or !en", textKey: "help.command.language" },
      { name: "auth", usage: "!auth", usageEn: "!auth", textKey: "help.command.auth" },
    ],
  },
  {
    id: 2,
    titleKey: "help.stats",
    commands: [
      { name: "bonservis", usage: "!bonservis [oyuncu adı]", usageEn: "!value [player name]", textKey: "career.help" },
      { name: "market", usage: "!market", usageEn: "!market", textKey: "career.help" },
      { name: "yukselenler", usage: "!yukselenler", usageEn: "!rising", textKey: "career.help" },
      { name: "dusenler", usage: "!dusenler", usageEn: "!falling", textKey: "career.help" },
      { name: "rekor", usage: "!rekor [oyuncu adı]", usageEn: "!record [player name]", textKey: "career.help" },
      { name: "karsilastir", usage: "!karsilastir Ad Soyad | Ad Soyad", usageEn: "!compare Full Name | Full Name", textKey: "career.help" },
      { name: "form", usage: "!form [oyuncu adı]", usageEn: "!form [player name]", textKey: "career.help" },
      { name: "kart", usage: "!kart [oyuncu adı]", usageEn: "!card [player name]", textKey: "career.help" },
      { name: "kariyer", usage: "!kariyer [oyuncu adı]", usageEn: "!career [player name]", textKey: "career.help" },
      { name: "rank", usage: "!stats veya !rank", usageEn: "!stats or !rank", textKey: "help.command.selfStats" },
      { name: "rank", usage: "!stats + ID veya !rank + ID", usageEn: "!stats + ID or !rank + ID", textKey: "help.command.otherStats" },
      { name: "seasonpoints", usage: "!sp", usageEn: "!seasonpoints", textKey: "help.command.seasonPoints" },
      { name: "motm", usage: "!my", usageEn: "!motm", textKey: "help.command.matchStar" },
      { name: "goal", usage: "!gol", usageEn: "!goal", textKey: "help.command.goalKing" },
      { name: "assist", usage: "!assist", usageEn: "!assist", textKey: "help.command.assistKing" },
      { name: "saves", usage: "!gk", usageEn: "!saves", textKey: "help.command.saves" },
      { name: "cs", usage: "!cs", usageEn: "!cs", textKey: "help.command.cleanSheets" },
      { name: "steals", usage: "!tç", usageEn: "!steals", textKey: "help.command.steals" },
      { name: "streakrecord", usage: "!serirekoru", usageEn: "!streakrecord", textKey: "help.command.streakRecord" },
    ],
  },
  {
    id: 3,
    titleKey: "help.chat",
    commands: [
      { name: "t", usage: "!t + MESAJ veya t + MESAJ", usageEn: "!t + MESSAGE or t + MESSAGE", textKey: "help.command.teamChat" },
      { name: "font", usage: "!font küçük / !font normal", usageEn: "!font small / !font normal", textKey: "help.command.font" },
    ],
  },
  {
    id: 4,
    titleKey: "help.game",
    commands: [
      { name: "afk", usage: "!afk", usageEn: "!afk", textKey: "help.command.afk" },
      { name: "change", usage: "!değiş", usageEn: "!change", textKey: "help.command.changePosition" },
      { name: "mevkim", usage: "!mevkim", usageEn: "!position", textKey: "help.command.formation" },
      { name: "time", usage: "!dk", usageEn: "!time", textKey: "help.command.matchTime" },
      { name: "afks", usage: "!afks", usageEn: "!afks", textKey: "help.command.afkPlayers" },
      { name: "streak", usage: "!seri", usageEn: "!streak", textKey: "help.command.winStreak" },
    ],
  },
  {
    id: 5,
    compact: true,
    titleKey: "help.complaint",
    commands: [
      { name: "admin", usage: "!yetkili + SEBEP veya !admin + SEBEP", usageEn: "!admin + REASON", textKey: "help.command.callAdmin" },
      { name: "vote", usage: "!oyla + ID veya !v + ID", usageEn: "!vote + ID or !v + ID", textKey: "help.command.voteKick" },
    ],
  },
  {
    id: 6,
    compact: true,
    titleKey: "help.discord",
    commands: [
      { name: "dc", usage: "!dc", usageEn: "!dc", textKey: "help.command.discord" },
      { name: "premium", usage: "!premium", usageEn: "!premium", textKey: "help.command.premium" },
    ],
  },
]);

module.exports = { HELP_CATEGORIES };
