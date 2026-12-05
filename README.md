# V7 REAL SOCCER — UFEG BOT

<p align="center">
  <b>A modular, realistic-football HaxBall room powered by Node.js, with JSON data storage out of the box.</b><br>
  <b>Node.js ile çalışan, modüler ve gerçekçi futbol kurallarına sahip HaxBall odası; varsayılan olarak JSON ile veri kaydı.</b>
</p>

<p align="center">
  <img src="kadoc.gif" width="48%" alt="UFEG BOT Gameplay 1">
  <img src="kadoc_2.gif" width="48%" alt="UFEG BOT Gameplay 2">
</p>

<p align="center">
  <a href="#-english">🇬🇧 English</a> &nbsp;|&nbsp; <a href="#-türkçe">🇹🇷 Türkçe</a>
</p>

---

<a id="-english"></a>

# 🇬🇧 English

**Contents:** [Overview](#overview) · [Quick start](#quick-start) · [Requirements](#requirements) · [Installation](#installation) · [Database providers](#database-providers) · [Troubleshooting](#troubleshooting) · [Configuration](#configuration) · [Discord](#discord-bot-optional) · [Admin titles](#admin-titles-and-automatic-admin) · [Admin Commands](#admin-commands) · [Premium](#premium-system) · [Match flow](#automatic-match-flow) · [Accounts & shot bar](#accounts-and-shot-bar) · [Scripts](#available-scripts) · [Clean package](#clean-distribution-package) · [PM2](#running-with-pm2-optional) · [FAQ](#faq) · [Structure](#project-structure)

## Overview

UFEG BOT is a headless HaxBall room built on [`node-haxball`](https://www.npmjs.com/package/node-haxball). Data is stored in a simple JSON store by default, so no Supabase account or external database is required. Supabase, PostgreSQL, MySQL, SQLite and MongoDB are available as optional providers. The room goes beyond the standard HaxBall experience by implementing real football rules and a persistent player career system.

### Features

- **Football rules:** offside, fouls, penalties, penalty shootouts, free kicks, corners, goal kicks and throw-ins
- **Match flow:** warm-up, formation and match phases, plus a "little match" mode for small player counts (see [Automatic match flow](#automatic-match-flow))
- **Referee system:** automated refereeing with advantage assessment
- **Player data:** accounts, match statistics, ratings, career progression, rank cards and leaderboards
- **Storage:** JSON by default; optional Supabase, PostgreSQL, MySQL, SQLite and MongoDB providers
- **Admin ranks:** Yönetim, Üst Yetkili, Yetkili and G. Yetkili titles with different command permissions
- **Moderation:** admin tools, ban voting, ban reports and inactivity/AFK handling
- **Premium system:** reserved slots and Premium management via CLI
- **Localization:** Turkish and English (`!tr`, `!en`)
- **Discord integration (optional):** match results with `.hbr` replays, in-game chat relay, ban reports and a live top-5 stats table
- **Operations:** PM2 support, performance monitoring and desync diagnostics

## Quick start

The whole setup in 4 steps. Details for each step are in [Installation](#installation).

1. Install **Node.js 22.15+**
2. Download the project and run `npm install`
3. Get a **HaxBall token** and your **auth value**
4. Copy `.env.example` to `.env`, fill in `HAXBALL_TOKEN` and `OWNER_AUTH`, then run `npm start`

With the default JSON provider (`DATABASE_PROVIDER=json`) nothing else is needed. Your data is prepared on first start and `db:setup` is not required. To use another database, see [Database providers](#database-providers).

## Requirements

- Node.js **22.15.0** or higher
- npm (comes with Node.js)
- A HaxBall headless room token and your own HaxBall player auth value
- *Optional:* whatever the setup guide of your chosen database provider asks for (see [Database providers](#database-providers)). The default JSON provider needs nothing extra.

## Installation

### 1. Install Node.js and the dependencies

1. Install Node.js (LTS or newer) from [nodejs.org](https://nodejs.org).
2. Check the version in a terminal:
   ```bash
   node -v
   ```
   It must print `v22.15.0` or higher.
3. Open a terminal **inside the project folder** and run:
   ```bash
   npm install
   ```

### 2. Get your HaxBall values

| Value | Where to get it |
|---|---|
| `HAXBALL_TOKEN` | Open [haxball.com/headlesstoken](https://www.haxball.com/headlesstoken), solve the captcha and copy the token. It is valid only for a short time, so **get it right before starting the room**. |
| `OWNER_AUTH` | Open [haxball.com/playerauth](https://www.haxball.com/playerauth) in the browser you play HaxBall with and copy the **public** auth value. This player becomes the owner (title: Yönetim). Never share your private key. |

### 3. Create and fill the `.env` file

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**Linux / macOS**

```bash
cp .env.example .env
```

Open `.env` in a text editor and fill in the required fields:

| Variable | Description |
|---|---|
| `HAXBALL_TOKEN` | HaxBall headless room token |
| `OWNER_AUTH` | HaxBall auth value of the owner |

`DATABASE_PROVIDER` is `json` by default, so you can leave it as is. Example (your own values will differ):

```env
DATABASE_PROVIDER=json
HAXBALL_TOKEN=thr1.xxxxxxxxxxxxxxxx
OWNER_AUTH=xxxxxxxxxxxxxxxx
```

Checklist before you continue:

- [ ] No extra spaces around `=`
- [ ] Values containing spaces or `#` are wrapped in double quotes

### 4. Start the room

```bash
npm start
```

Alternatively: `node index.js`

Data files are prepared on the first start. You do not need to run `db:setup` with the JSON provider. To stop a room running in the terminal, press `Ctrl+C`.

## Database providers

The default is **JSON**: `DATABASE_PROVIDER=json`. It needs no Supabase account and no external database.

| Provider | Notes |
|---|---|
| JSON | Default. No setup step. |
| Supabase | Optional. |
| PostgreSQL | Optional. Set the provider value to `postgres`. |
| MySQL | Optional. |
| SQLite | Optional. |
| MongoDB | Optional. |

- Each provider has its own setup guide in its own folder: `json/`, `supabase/`, `postgresql/`, `mysql/`, `sqlite/`, `mongodb/`. The shared guide is `database/README.md`.
- **Changing the provider does not move your existing data automatically.**
- `npm run db:check` checks the **selected** provider, not only Supabase.
- `npm run db:setup:standalone` is specific to Supabase.

<details>
<summary><b>Supabase quick reference (optional provider)</b></summary>

Use a **new, empty Supabase project** created only for this bot. You need three values, and **all three must come from the same project**. The full walkthrough is in the `supabase/` guide.

| Variable | Where to find it |
|---|---|
| `SUPABASE_URL` | **Connect** button on the project page → **Project URL** (`https://abcdefghijklmn.supabase.co`) |
| `SUPABASE_SECRET_KEY` | **Project Settings → API Keys → Secret keys**. It starts with `sb_secret_`. A `sb_publishable_` or old `anon` key will **not** work. Never share it or upload it to GitHub. |
| `SUPABASE_DB_URL` | **Connect** → **Session pooler** connection string, with `[YOUR-PASSWORD]` replaced by your database password (remove the square brackets too) |

- Use the **Session pooler**, not the Direct connection. The direct connection often needs IPv6, which many home networks do not have.
- If your password contains special characters, encode them: `@` → `%40`, `/` → `%2F`, `#` → `%23`, `%` → `%25`, `:` → `%3A`, `?` → `%3F`. Easiest: reset the password to letters and digits only (**Project Settings → Database → Reset database password**).
- Checklist: the project code is the **same** in `SUPABASE_URL` and `SUPABASE_DB_URL`, and no `[` `]` brackets are left in the connection string.

</details>

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `config:check` says a value is missing | Typo in the variable name, or `.env` is not in the project root | Compare with `.env.example`; the file must be named exactly `.env` |
| Token error or room does not open | `HAXBALL_TOKEN` expired or already used | Get a fresh token and start immediately |
| Changed `.env` but nothing changed | The bot was not restarted | Stop with `Ctrl+C` and run `npm start` again |
| `Unsupported engine` or syntax errors | Node.js is too old | Install Node.js 22.15 or newer and run `npm install` again |
| `db:check` fails | The selected provider is not configured correctly | Follow the setup guide of the provider you selected (see [Database providers](#database-providers)) |

**Supabase only:**

| Symptom | Likely cause | Fix |
|---|---|---|
| `password authentication failed` | Wrong password, or special characters not encoded | Reset the database password to letters and digits only and update `SUPABASE_DB_URL` |
| `ENOTFOUND`, `ETIMEDOUT` or connection hangs | Direct connection used (IPv6 problem) | Use the **Session pooler** string from **Connect** |
| `Tenant or user not found` | Wrong project code or region in the connection string | Copy the Session pooler string again from **Connect** |
| `Invalid API key`, `401` | Publishable/anon key used instead of the secret key | Use the key that starts with `sb_secret_` |
| Values seem right but nothing connects | URL, key and connection string belong to different projects | Take all three from the same Supabase project |
| It worked before, now the database fails | Free Supabase projects can be paused after long inactivity | Open the project in the Supabase dashboard and restore it |

Exact error texts can differ slightly between versions.

## Configuration

All options are documented inside `.env.example`. The most commonly used ones:

| Variable | Description | Default |
|---|---|---|
| `DATABASE_PROVIDER` | Data storage provider (`json` or an optional provider; PostgreSQL uses `postgres`) | `json` |
| `ROOM_NAME` | Room name | `REAL SOCCER` |
| `ROOM_PASSWORD` | Optional room password | *(empty)* |
| `ROOM_PUBLIC` | List the room publicly | `false` |
| `MAP_NAME_PREFIX` | Prefix for map titles (does not change the pitch) | `REAL SOCCER` |
| `ROOM_MAX_PLAYERS` | Total room capacity | `21` |
| `VIP_RESERVED_SLOTS` | Slots reserved for Premium players | `3` |
| `ADMIN_RESERVED_SLOTS` | Extra slots reserved for admins | `3` |
| `OWNER_AUTH` | Owner auth (title: Yönetim), only one owner | *(required)* |
| `MANAGEMENT_AUTHS` | Auth values with the Yönetim title, comma-separated | *(empty)* |
| `SENIOR_ADMIN_AUTHS` | Auth values with the Üst Yetkili title, comma-separated | *(empty)* |
| `ADMIN_AUTHS` | Auth values with the Yetkili title, comma-separated | *(empty)* |
| `MATCH_DURATION_MINUTES` | Match length in minutes | `7` |
| `REPLAY_ENABLED` | Enable match replay recording | `true` |
| `DISCORD_ENABLED` | Enable the Discord bot | `false` |

> Wrap values that contain spaces or `#` in double quotes. Restart the bot after changing any value.

### Discord bot (optional)

The room works fine without Discord. To enable it:

1. Open the [Discord Developer Portal](https://discord.com/developers/applications), create an application, add a **Bot** and copy its token.
2. Invite the bot to your server and give it permission to view channels, send messages and attach files in the channels you will use.
3. In Discord, enable **Settings → Advanced → Developer Mode**. Then right-click a channel and choose **Copy Channel ID**.
4. Fill in `.env`:

   ```env
   DISCORD_ENABLED=true
   DISCORD_BOT_TOKEN=your_bot_token
   DISCORD_MATCH_CHANNEL_ID=123456789012345678
   ```

5. Restart the bot.

Channels you do not need can be left empty.

| Variable | Purpose |
|---|---|
| `DISCORD_MATCH_CHANNEL_ID` | Match results and `.hbr` replay files (requires `REPLAY_ENABLED=true`) |
| `DISCORD_CHAT_CHANNEL_ID` | Public and team chat relay (commands and passwords are never sent) |
| `DISCORD_BAN_CHANNEL_ID` | Ban reports |
| `DISCORD_STATS_CHANNEL_ID` | Pinned top-5 table, updated after every recorded match |

## Admin Titles and Automatic Admin

Titles are shown in the room in Turkish, exactly as listed here.

| Setting | Title |
|---|---|
| `OWNER_AUTH` | Yönetim (Management), only one owner |
| `MANAGEMENT_AUTHS` | Yönetim (Management) |
| `SENIOR_ADMIN_AUTHS` | Üst Yetkili (Senior Admin) |
| `ADMIN_AUTHS` | Yetkili (Admin) |
| Admin granted in-game | G. Yetkili |

- Players in the permanent lists become admin automatically when they join.
- A list can hold several auth values, separated by commas.
- If an auth is in more than one list, the higher title is used.
- Temporary (in-game) admin is **not** given again automatically on rejoin.
- Having the Yönetim title does **not** allow using owner-only commands.
- Admin chat is bold white, for example: `⟦Lv.18⟧ Üst Yetkili • Efe ❯ Merhaba`.

## Admin Commands

Type these in the room chat. `[id]` is the player's number in the room. Many commands have separate English and Turkish names; where a command is listed with the same name in both columns, it has a single name.

**Permissions**

| Action | Yönetim / Owner | Üst Yetkili | Yetkili | G. Yetkili |
|---|:---:|:---:|:---:|:---:|
| Kick and ban | ✅ | ✅ | ✅ | ✅ |
| Remove a ban and clear all bans | ✅ | ✅ | ✅ | ❌ |
| `!otobot` | ✅ | ✅ | ❌ | ❌ |
| `!closebot`, `!openbot` | ✅ | ❌ | ❌ | ❌ |

- Commands that are not in the table can be used by players who are admins in the room.
- `!restart` and `!1` have extra protection for the configured administrator accounts.
- To use `!banlist`, the player must be logged in to their player account.
- Premium commands are owner-only (see [Premium system](#premium-system)).

### Room management

| English | Türkçe | Description |
|---|---|---|
| `!restart` | `!restart` | Restarts the room and the match flow based on the current player count. |
| `!1 ` | `!1 ` | Toggles room admin for the configured administrator. The command must end with a space. |

### Automatic management

| English | Türkçe | Description |
|---|---|---|
| `!otobot` | `!otobot` | Toggles the Premium/admin slot protection, which is **on by default**. When it is turned off, normal players can also join the reserved slots; the total capacity does not change. Its announcements are bold white. |
| `!closebot` | `!closebot` | Stops the game and turns off automatic match management and pending transitions. Maps and the game can then be managed by hand. Registration/login and moderation keep working. |
| `!openbot` | `!openbot` | Restarts automatic management based on the player count. |

### Player actions

| English | Türkçe | Description |
|---|---|---|
| `!kick [id] [reason]` | `!at [id] [sebep]` | Kicks the player from the room. A default reason is used if none is given. |
| `!ban [id] [reason]` | `!yasakla [id] [sebep]` | Bans the player from the room for one hour. The optional reason is added to the ban. |
| `!mute [id] [minutes]` | `!sustur [id] [dakika]` | Mutes the player for the given time. Defaults to 2 minutes; valid range is 1–60 minutes. |
| `!unmute [id]` | `!susturac [id]` / `!susturaç [id]` | Removes the player's mute. |

### Ban management

| English | Türkçe | Description |
|---|---|---|
| `!banlist [page]` | `!banlistesi [sayfa]` | Lists active bans, five per page. Opens page 1 if no page is given. Use the number shown in the list to remove a ban. |
| `!unban [number]` | `!bankaldır [numara]` / `!bankaldir [numara]` | Removes a ban listed by the last `!banlist` command. The list selection stays valid for 5 minutes. |
| `!clearbans` | `!bantemizle` / `!banlarıtemizle` | Clears all bans of the room. |

### Chat management

| English | Türkçe | Description |
|---|---|---|
| `!muteall` | `!sohbetkapat` | Stops non-admin players from writing in the public chat. |
| `!unmuteall` | `!sohbetac` / `!sohbetaç` | Reopens the public chat. |

### Room password

| English | Türkçe | Description |
|---|---|---|
| `!roompassword [password]` | `!odasifre [şifre]` / `!odaşifre [şifre]` | Sets the room password. |
| `!removeroompassword` | `!odasifrekaldir` / `!odaşifrekaldır` | Removes the room password. |
| `!showroompassword` | `!odasifregoster` / `!odaşifregöster` | Shows the current room password only to the admin who used the command. |

### Game and appearance

| English | Türkçe | Description |
|---|---|---|
| `!centerball` | `!santra` | After five seconds, cancels the stationary ball and moves only the ball to the center. |
| `!kit` / `!teamcolors` | `!forma` | Lists, applies, shows or resets team kits and colors (see examples below). |
| `!test [announcement]` | `!test [anons]` | Shows a preview of the given announcement only to the admin who used the command. Available preview names are listed if the command is missing an argument or used incorrectly. |

**Kit examples**

| Command | Description |
|---|---|
| `!kit list [group] [page]` / `!forma liste [grup] [sayfa]` | Lists the kit catalog. |
| `!kit red [team or colour]` | Applies a kit or color to the red team. |
| `!forma mavi [takım veya renk]` | Applies a kit or color to the blue team. |
| `!kit status` / `!forma durum` | Shows the selected colors of both teams. |
| `!kit reset` / `!forma sıfırla` | Resets both teams to the original colors. |

> **Note:** `!admin [reason]` / `!yetkili [sebep]` sends a help call to the admins. It does not require admin rights, so it is not part of the admin command list.

## Premium System

Premium gives players reserved room slots.

- Only the **owner** can use `!grantpremium [id] [days]` (Turkish: `!premiumver [id] [gün]`).
- If the player has no active Premium, the duration is granted directly.
- If the player already has active Premium, you are offered two options: **1** adds the days to the current duration, **2** sets a new duration starting from today.
- Other people in the management list do **not** gain the owner-only right to grant Premium.

Terminal commands:

```bash
npm run premium -- get AUTH
npm run premium -- grant AUTH 30
npm run premium -- revoke AUTH
```

## Automatic Match Flow

The flow is based on the players who are logged in and not AFK.

- At startup or after `!openbot`: **0–3 players** → warm-up; **4–9 players** → little match; **10 or more** → formation.
- The first switch from warm-up to a little match happens at **4 players**, as a **2v2**.
- During a little match, if the player count drops to **1**, the room returns to warm-up.

The start thresholds and the rules of an ongoing match are different, so they should not be mixed up.

## Accounts and Shot Bar

- Players are recognized by their auth. When a password-protected account logs in successfully with a different auth, the new auth replaces the old one. Career and Premium are kept.
- For the shot bar, pre-roll preparation against joint tears at the start is **on** by default, and diagnostic logs are **off** by default. This does not mean that desync can never happen.

## Available Scripts

| Command | Description |
|---|---|
| `npm start` | Start the room |
| `npm run config:check` | Validate the configuration |
| `npm run db:setup` | Create the database schema (not required with the default JSON provider) |
| `npm run db:setup:standalone` | Supabase-specific setup |
| `npm run db:check` | Check the selected database provider |
| `npm run db:smoke` | Run a live database smoke test |
| `npm run premium` | Manage Premium players (see [Premium system](#premium-system)) |
| `npm run paketle` | Build a clean distribution package: `dist/ufeg-bot.zip` |
| `npm test` | Run the test suite |
| `npm run perf:bench` | Run the room benchmark |
| `npm run perf:soak` | Run the long-duration soak test |

## Clean Distribution Package

```bash
npm run paketle
```

The output is `dist/ufeg-bot.zip`. The clean ZIP does not contain `.env`, Git history, personal data, logs or match records. Data files can be created once the bot is running, and if `REPLAY_ENABLED=true`, match recordings can be taken.

## Running with PM2 (optional)

PM2 keeps the room running in the background and restarts it if it crashes. An `ecosystem.config.cjs` file is included. The process name is controlled by `PM2_APP_NAME` (default: `ufeg-bot`).

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 logs ufeg-bot
```

Useful PM2 commands:

| Command | Description |
|---|---|
| `pm2 status` | List running processes |
| `pm2 restart ufeg-bot` | Restart the room (needed after editing `.env`) |
| `pm2 stop ufeg-bot` | Stop the room |

## FAQ

**Do I need Supabase or an external database?**
No. The default provider is JSON (`DATABASE_PROVIDER=json`). Supabase, PostgreSQL, MySQL, SQLite and MongoDB are optional.

**Do I need to run `db:setup`?**
Not with the default JSON provider; data is prepared on first start. For other providers, follow the guide of that provider.

**If I change the database provider, is my data moved?**
No. Changing the provider does not migrate existing data automatically.

**Can I use the same Supabase project for two rooms?**
If you use Supabase, the bot expects an empty project of its own. Create a separate project for each room.

**I changed `.env` but nothing happened.**
Restart the bot. Values are read only at startup.

**The room is not visible in the HaxBall room list.**
`ROOM_PUBLIC` defaults to `false`. Set `ROOM_PUBLIC=true` to list the room publicly, then restart.

**Is it safe to upload my `.env` to GitHub?**
No. `.env` contains secrets and must never be shared or committed. It is already listed in `.gitignore`.

## Project Structure

```
├── assets/maps/        # Stadium files (.hbs): match, warm-up, penalty, formation
├── config/             # Room, rules, announcements, formations and team colors
├── database/           # Shared database guide (README.md)
├── scripts/            # Setup, checks, Premium management, packaging, benchmarks
├── src/
│   ├── commands/       # In-game chat commands
│   ├── football/       # Ball physics, match logic, players and rules
│   ├── phases/         # Warm-up, formation and match-flow phases
│   ├── room/           # Room callbacks, players, moderation, diagnostics
│   └── i18n/           # Turkish / English localization
└── index.js            # Entry point
```

---

<a id="-türkçe"></a>

# 🇹🇷 Türkçe

**İçindekiler:** [Genel Bakış](#genel-bakış) · [Hızlı Başlangıç](#hızlı-başlangıç) · [Gereksinimler](#gereksinimler) · [Kurulum](#kurulum) · [Veritabanı Sağlayıcıları](#veritabanı-sağlayıcıları) · [Sorun Giderme](#sorun-giderme) · [Yapılandırma](#yapılandırma) · [Discord](#discord-botu-isteğe-bağlı) · [Admin Unvanları](#admin-unvanları-ve-otomatik-adminlik) · [Admin Komutları](#admin-komutları) · [Premium](#premium-sistemi) · [Maç Akışı](#otomatik-maç-akışı) · [Hesaplar ve Şut Barı](#hesaplar-ve-şut-barı) · [Komutlar](#kullanılabilir-komutlar) · [Temiz Paket](#temiz-dağıtım-paketi) · [PM2](#pm2-ile-çalıştırma-isteğe-bağlı) · [SSS](#sık-sorulan-sorular) · [Yapı](#proje-yapısı)

## Genel Bakış

UFEG BOT, [`node-haxball`](https://www.npmjs.com/package/node-haxball) üzerine kurulu bir HaxBall headless odasıdır. Veriler varsayılan olarak basit bir JSON deposunda tutulur; Supabase hesabı veya harici bir veritabanı zorunlu değildir. Supabase, PostgreSQL, MySQL, SQLite ve MongoDB isteğe bağlı sağlayıcılar olarak kullanılabilir. Oda, standart HaxBall deneyiminin ötesine geçerek gerçek futbol kurallarını ve kalıcı bir oyuncu kariyer sistemini sunar.

### Özellikler

- **Futbol kuralları:** ofsayt, faul, penaltı, penaltı atışları, serbest vuruş, korner, kale vuruşu ve taç atışı
- **Maç akışı:** ısınma, diziliş ve maç aşamaları; ayrıca az oyuncuyla oynanan "little maç" modu ([Otomatik maç akışı](#otomatik-maç-akışı))
- **Hakem sistemi:** avantaj değerlendirmesi yapan otomatik hakem
- **Oyuncu verileri:** hesaplar, maç istatistikleri, puanlama, kariyer ilerlemesi, rank kartları ve liderlik tabloları
- **Veri kaydı:** varsayılan JSON; isteğe bağlı Supabase, PostgreSQL, MySQL, SQLite ve MongoDB
- **Admin kademeleri:** Yönetim, Üst Yetkili, Yetkili ve G. Yetkili unvanları ve farklı komut yetkileri
- **Moderasyon:** yönetici araçları, oylamayla ban, ban raporları ve AFK/hareketsizlik denetimi
- **Premium sistemi:** ayrılmış slotlar ve komut satırından Premium yönetimi
- **Dil desteği:** Türkçe ve İngilizce (`!tr`, `!en`)
- **Discord entegrasyonu (isteğe bağlı):** `.hbr` kayıtlı maç sonuçları, oyun içi sohbet aktarımı, ban raporları ve canlı ilk 5 istatistik tablosu
- **İşletim:** PM2 desteği, performans takibi ve desync tanılama

## Hızlı Başlangıç

Tüm kurulum 4 adımda özetlenmiştir. Her adımın ayrıntısı [Kurulum](#kurulum) bölümündedir.

1. **Node.js 22.15+** kur
2. Projeyi indir ve `npm install` çalıştır
3. **HaxBall token** ve **auth değerini** al
4. `.env.example` dosyasını `.env` olarak kopyala, `HAXBALL_TOKEN` ve `OWNER_AUTH` değerlerini doldur, sonra `npm start` çalıştır

Varsayılan JSON sağlayıcısıyla (`DATABASE_PROVIDER=json`) başka bir şey gerekmez. Veriler ilk açılışta hazırlanır; `db:setup` zorunlu değildir. Başka bir veritabanı kullanmak için [Veritabanı Sağlayıcıları](#veritabanı-sağlayıcıları) bölümüne bak.

## Gereksinimler

- Node.js **22.15.0** veya üzeri
- npm (Node.js ile birlikte gelir)
- HaxBall headless oda tokeni ve kendi oyuncu auth değerin
- *İsteğe bağlı:* seçtiğin veritabanı sağlayıcısının kurulum rehberinin istediği şeyler ([Veritabanı Sağlayıcıları](#veritabanı-sağlayıcıları)). Varsayılan JSON sağlayıcısı ek bir şey gerektirmez.

## Kurulum

### 1. Node.js ve bağımlılıkları kur

1. [nodejs.org](https://nodejs.org) adresinden Node.js'i (LTS veya daha yeni) kur.
2. Terminalde sürümü kontrol et:
   ```bash
   node -v
   ```
   Çıktı `v22.15.0` veya daha yüksek olmalı.
3. Terminali **proje klasöründe** aç ve çalıştır:
   ```bash
   npm install
   ```

### 2. HaxBall değerlerini al

| Değer | Nereden alınır |
|---|---|
| `HAXBALL_TOKEN` | [haxball.com/headlesstoken](https://www.haxball.com/headlesstoken) adresini aç, captcha'yı çöz ve tokeni kopyala. Token kısa süre geçerlidir, bu yüzden **odayı başlatmadan hemen önce al**. |
| `OWNER_AUTH` | HaxBall oynadığın tarayıcıda [haxball.com/playerauth](https://www.haxball.com/playerauth) adresini aç ve **public** auth değerini kopyala. Bu oyuncu owner olur (unvan: Yönetim). Private key'ini kimseyle paylaşma. |

### 3. `.env` dosyasını oluştur ve doldur

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**Linux / macOS**

```bash
cp .env.example .env
```

`.env` dosyasını bir metin düzenleyicide aç ve zorunlu alanları doldur:

| Alan | Açıklama |
|---|---|
| `HAXBALL_TOKEN` | HaxBall headless oda tokeni |
| `OWNER_AUTH` | Owner olacak oyuncunun HaxBall auth değeri |

`DATABASE_PROVIDER` varsayılan olarak `json`'dur, olduğu gibi bırakabilirsin. Örnek (senin değerlerin farklı olacak):

```env
DATABASE_PROVIDER=json
HAXBALL_TOKEN=thr1.xxxxxxxxxxxxxxxx
OWNER_AUTH=xxxxxxxxxxxxxxxx
```

Devam etmeden önce kontrol listesi:

- [ ] `=` işaretinin etrafında fazladan boşluk yok
- [ ] Boşluk veya `#` içeren değerler çift tırnak içinde

### 4. Odayı başlat

```bash
npm start
```

Alternatif: `node index.js`

Veri dosyaları ilk açılışta hazırlanır. JSON sağlayıcısıyla `db:setup` çalıştırman gerekmez. Terminalde çalışan odayı kapatmak için `Ctrl+C` kullan.

## Veritabanı Sağlayıcıları

Varsayılan **JSON**'dur: `DATABASE_PROVIDER=json`. Supabase hesabı veya harici veritabanı gerektirmez.

| Sağlayıcı | Not |
|---|---|
| JSON | Varsayılan. Kurulum adımı yok. |
| Supabase | İsteğe bağlı. |
| PostgreSQL | İsteğe bağlı. Sağlayıcı değeri `postgres` olmalıdır. |
| MySQL | İsteğe bağlı. |
| SQLite | İsteğe bağlı. |
| MongoDB | İsteğe bağlı. |

- Her sağlayıcının kendi klasöründe ayrı bir kurulum rehberi vardır: `json/`, `supabase/`, `postgresql/`, `mysql/`, `sqlite/`, `mongodb/`. Ortak rehber `database/README.md` içindedir.
- **Sağlayıcıyı değiştirmek mevcut verileri otomatik taşımaz.**
- `npm run db:check` yalnız Supabase'i değil, **seçili** sağlayıcıyı kontrol eder.
- `npm run db:setup:standalone` Supabase'e özeldir.

<details>
<summary><b>Supabase hızlı başvuru (isteğe bağlı sağlayıcı)</b></summary>

Yalnızca bu bot için oluşturulmuş **yeni ve boş bir Supabase projesi** kullan. Üç değer gerekir ve **üçü de aynı projeden olmalı**. Tam anlatım `supabase/` rehberindedir.

| Değişken | Nerede bulunur |
|---|---|
| `SUPABASE_URL` | Proje sayfasındaki **Connect** düğmesi → **Project URL** (`https://abcdefghijklmn.supabase.co`) |
| `SUPABASE_SECRET_KEY` | **Project Settings → API Keys → Secret keys**. `sb_secret_` ile başlar. `sb_publishable_` ile başlayan veya eski `anon` anahtarı **çalışmaz**. Kimseyle paylaşma, GitHub'a yükleme. |
| `SUPABASE_DB_URL` | **Connect** → **Session pooler** bağlantı dizesi; `[YOUR-PASSWORD]` yerine veritabanı parolanı yaz (köşeli parantezleri de sil) |

- **Direct connection değil, Session pooler kullan.** Direct bağlantı çoğu zaman IPv6 gerektirir; birçok ev internetinde IPv6 olmadığı için bağlanamaz.
- Parolanda özel karakter varsa encode et: `@` → `%40`, `/` → `%2F`, `#` → `%23`, `%` → `%25`, `:` → `%3A`, `?` → `%3F`. En kolayı: parolayı sadece harf ve rakamdan oluşacak şekilde sıfırlamak (**Project Settings → Database → Reset database password**).
- Kontrol: proje kodu `SUPABASE_URL` ve `SUPABASE_DB_URL` içinde **aynı** olmalı ve bağlantı dizesinde `[` `]` köşeli parantezleri kalmamalı.

</details>

## Sorun Giderme

| Belirti | Olası sebep | Çözüm |
|---|---|---|
| `config:check` bir değerin eksik olduğunu söylüyor | Değişken adında yazım hatası veya `.env` proje ana klasöründe değil | `.env.example` ile karşılaştır; dosyanın adı tam olarak `.env` olmalı |
| Token hatası veya oda açılmıyor | `HAXBALL_TOKEN` süresi dolmuş veya kullanılmış | Yeni token al ve hemen başlat |
| `.env`'i değiştirdim ama bir şey değişmedi | Bot yeniden başlatılmadı | `Ctrl+C` ile durdur, `npm start` ile tekrar başlat |
| `Unsupported engine` veya sözdizimi hataları | Node.js çok eski | Node.js 22.15 veya üzerini kur, `npm install`'ı tekrar çalıştır |
| `db:check` başarısız | Seçili sağlayıcı doğru yapılandırılmamış | Seçtiğin sağlayıcının kurulum rehberini izle ([Veritabanı Sağlayıcıları](#veritabanı-sağlayıcıları)) |

**Yalnız Supabase için:**

| Belirti | Olası sebep | Çözüm |
|---|---|---|
| `password authentication failed` | Parola yanlış veya özel karakterler encode edilmemiş | Veritabanı parolasını sadece harf ve rakam olacak şekilde sıfırla, `SUPABASE_DB_URL`'yi güncelle |
| `ENOTFOUND`, `ETIMEDOUT` veya bağlantı takılıyor | Direct bağlantı kullanılmış (IPv6 sorunu) | **Connect** içinden **Session pooler** dizesini kullan |
| `Tenant or user not found` | Bağlantı dizesinde proje kodu veya bölge yanlış | **Connect**'ten Session pooler dizesini baştan kopyala |
| `Invalid API key`, `401` | Secret key yerine publishable/anon anahtarı kullanılmış | `sb_secret_` ile başlayan anahtarı kullan |
| Değerler doğru görünüyor ama bağlanmıyor | URL, anahtar ve bağlantı dizesi farklı projelere ait | Üçünü de aynı Supabase projesinden al |
| Eskiden çalışıyordu, şimdi veritabanı hata veriyor | Ücretsiz Supabase projeleri uzun süre kullanılmazsa duraklatılabilir | Supabase panelinde projeyi aç ve geri yükle |

Hata mesajlarının tam metni sürüme göre biraz değişebilir.

## Yapılandırma

Tüm seçeneklerin açıklaması `.env.example` dosyasındadır. En sık kullanılanlar:

| Alan | Açıklama | Varsayılan |
|---|---|---|
| `DATABASE_PROVIDER` | Veri kayıt sağlayıcısı (`json` veya isteğe bağlı bir sağlayıcı; PostgreSQL için `postgres`) | `json` |
| `ROOM_NAME` | Oda adı | `REAL SOCCER` |
| `ROOM_PASSWORD` | İsteğe bağlı oda şifresi | *(boş)* |
| `ROOM_PUBLIC` | Odanın herkese açık listede görünmesi | `false` |
| `MAP_NAME_PREFIX` | Harita başlıklarının ön eki (saha çizimini değiştirmez) | `REAL SOCCER` |
| `ROOM_MAX_PLAYERS` | Toplam oda kapasitesi | `21` |
| `VIP_RESERVED_SLOTS` | Premium oyunculara ayrılan slot sayısı | `3` |
| `ADMIN_RESERVED_SLOTS` | Yöneticilere ayrılan ek slot sayısı | `3` |
| `OWNER_AUTH` | Owner auth değeri (unvan: Yönetim), yalnız bir owner | *(zorunlu)* |
| `MANAGEMENT_AUTHS` | Yönetim unvanlı auth değerleri (virgülle ayrılır) | *(boş)* |
| `SENIOR_ADMIN_AUTHS` | Üst Yetkili unvanlı auth değerleri (virgülle ayrılır) | *(boş)* |
| `ADMIN_AUTHS` | Yetkili unvanlı auth değerleri (virgülle ayrılır) | *(boş)* |
| `MATCH_DURATION_MINUTES` | Maç süresi (dakika) | `7` |
| `REPLAY_ENABLED` | Maç kaydı (replay) alma | `true` |
| `DISCORD_ENABLED` | Discord botunu etkinleştirme | `false` |

> Boşluk veya `#` içeren değerleri çift tırnak içine al. Herhangi bir değeri değiştirdikten sonra botu yeniden başlat.

### Discord botu (isteğe bağlı)

Oda Discord olmadan da sorunsuz çalışır. Etkinleştirmek için:

1. [Discord Developer Portal](https://discord.com/developers/applications) sayfasında bir uygulama oluştur, bir **Bot** ekle ve tokenini kopyala.
2. Botu sunucuna davet et ve kullanacağın kanallarda kanalı görme, mesaj gönderme ve dosya ekleme izinlerini ver.
3. Discord'da **Ayarlar → Gelişmiş → Geliştirici Modu**'nu aç. Sonra bir kanala sağ tıkla ve **Kanal Kimliğini Kopyala**'yı seç.
4. `.env` dosyasını doldur:

   ```env
   DISCORD_ENABLED=true
   DISCORD_BOT_TOKEN=bot_tokenin
   DISCORD_MATCH_CHANNEL_ID=123456789012345678
   ```

5. Botu yeniden başlat.

Kullanmayacağın kanalları boş bırakabilirsin.

| Alan | Amaç |
|---|---|
| `DISCORD_MATCH_CHANNEL_ID` | Maç sonuçları ve `.hbr` kayıtları (`REPLAY_ENABLED=true` gerekir) |
| `DISCORD_CHAT_CHANNEL_ID` | Genel ve takım sohbeti aktarımı (komut ve parola gönderilmez) |
| `DISCORD_BAN_CHANNEL_ID` | Ban raporları |
| `DISCORD_STATS_CHANNEL_ID` | Her maç kaydından sonra güncellenen sabit ilk 5 tablosu |

## Admin Unvanları ve Otomatik Adminlik

| Ayar | Unvan |
|---|---|
| `OWNER_AUTH` | Yönetim — yalnız bir owner |
| `MANAGEMENT_AUTHS` | Yönetim |
| `SENIOR_ADMIN_AUTHS` | Üst Yetkili |
| `ADMIN_AUTHS` | Yetkili |
| Oyun içinde verilen adminlik | G. Yetkili |

- Kalıcı listelerdeki oyuncular girişte otomatik admin olur.
- Listelerde birden fazla auth virgülle ayrılabilir.
- Bir auth birden fazla listedeyse üst unvan kullanılır.
- Geçici adminlik yeniden girişte otomatik verilmez.
- Yönetim unvanına sahip olmak owner'a özel komutları kullanma hakkı **vermez**.
- Admin sohbetleri kalın beyazdır, örnek: `⟦Lv.18⟧ Üst Yetkili • Efe ❯ Merhaba`.

## Admin Komutları

Bu komutları oda sohbetine yaz. `[id]`, oyuncunun odadaki numarasıdır. Birçok komutun ayrı İngilizce ve Türkçe adı vardır; iki sütunda da aynı adla listelenen komutun tek bir adı vardır.

**Yetkiler**

| İşlem | Yönetim / Owner | Üst Yetkili | Yetkili | G. Yetkili |
|---|:---:|:---:|:---:|:---:|
| Kick ve ban | ✅ | ✅ | ✅ | ✅ |
| Ban kaldırma ve tüm banları temizleme | ✅ | ✅ | ✅ | ❌ |
| `!otobot` | ✅ | ✅ | ❌ | ❌ |
| `!closebot`, `!openbot` | ✅ | ❌ | ❌ | ❌ |

- Tabloda olmayan komutlar odada admin olan oyuncular tarafından kullanılabilir.
- `!restart` ve `!1`, yapılandırılmış yönetici hesapları için özel korumaya sahiptir.
- `!banlist` komutunu kullanmak için oyuncu hesabında oturum açmış olmalısın.
- Premium komutları yalnız owner'a özeldir ([Premium sistemi](#premium-sistemi)).

### Oda yönetimi

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!restart` | `!restart` | Odayı ve oyun akışını mevcut oyuncu sayısına göre yeniden başlatır. |
| `!1 ` | `!1 ` | Yapılandırılmış yöneticinin oda adminliğini açıp kapatır. Komutun sonunda bir boşluk bulunmalı. |

### Otomatik yönetim

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!otobot` | `!otobot` | Varsayılan olarak **açık** olan Premium/admin kontenjan korumasını değiştirir. Kapatılınca ayrılmış yerlere normal oyuncular da girebilir; toplam kapasite değişmez. Anonsları kalın beyazdır. |
| `!closebot` | `!closebot` | Oyunu durdurur, otomatik maç yönetimini ve bekleyen geçişleri kapatır. Haritalar ve oyun elle yönetilebilir. Kayıt/giriş ve moderasyon kullanılmaya devam eder. |
| `!openbot` | `!openbot` | Oyuncu sayısına göre otomatik yönetimi yeniden başlatır. |

### Oyuncu işlemleri

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!kick [id] [reason]` | `!at [id] [sebep]` | Oyuncuyu odadan atar. Sebep yazılmazsa varsayılan sebep kullanılır. |
| `!ban [id] [reason]` | `!yasakla [id] [sebep]` | Oyuncuyu bir saatliğine odadan yasaklar. İsteğe bağlı sebep yasağa eklenir. |
| `!mute [id] [minutes]` | `!sustur [id] [dakika]` | Oyuncuyu belirtilen süreyle susturur. Süre verilmezse 2 dakika uygulanır; geçerli aralık 1–60 dakikadır. |
| `!unmute [id]` | `!susturac [id]` / `!susturaç [id]` | Oyuncunun susturmasını kaldırır. |

### Yasak yönetimi

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!banlist [page]` | `!banlistesi [sayfa]` | Aktif yasakları sayfa başına beş kayıt olacak şekilde listeler. Sayfa yazılmazsa ilk sayfa açılır. Listede görünen sıra numarasıyla yasağı kaldırabilirsin. |
| `!unban [number]` | `!bankaldır [numara]` / `!bankaldir [numara]` | Son `!banlist` komutunda listelenen yasağı kaldırır. Liste seçimi 5 dakika geçerlidir. |
| `!clearbans` | `!bantemizle` / `!banlarıtemizle` | Odanın tüm yasaklarını temizler. |

### Sohbet yönetimi

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!muteall` | `!sohbetkapat` | Admin olmayan oyuncuların genel sohbete yazmasını kapatır. |
| `!unmuteall` | `!sohbetac` / `!sohbetaç` | Genel sohbeti yeniden açar. |

### Oda şifresi

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!roompassword [password]` | `!odasifre [şifre]` / `!odaşifre [şifre]` | Oda şifresini ayarlar. |
| `!removeroompassword` | `!odasifrekaldir` / `!odaşifrekaldır` | Oda şifresini kaldırır. |
| `!showroompassword` | `!odasifregoster` / `!odaşifregöster` | Mevcut oda şifresini yalnızca komutu kullanan admin'e gösterir. |

### Oyun ve görünüm

| İngilizce | Türkçe | Açıklama |
|---|---|---|
| `!centerball` | `!santra` | Beş saniye sonra duran topu iptal edip yalnızca topu merkeze koyar. |
| `!kit` / `!teamcolors` | `!forma` | Takım formasını veya rengini listeler, uygular, mevcut durumu gösterir ya da orijinal renge döndürür (örnekler aşağıda). |
| `!test [announcement]` | `!test [anons]` | Belirtilen anonsun önizlemesini yalnızca komutu kullanan admin'e gösterir. Kullanılabilir önizleme adları eksik veya geçersiz kullanımda listelenir. |

**Forma örnekleri**

| Komut | Açıklama |
|---|---|
| `!kit list [group] [page]` / `!forma liste [grup] [sayfa]` | Forma kataloğunu listeler. |
| `!kit red [team or colour]` | Kırmızı takıma forma/renk uygular. |
| `!forma mavi [takım veya renk]` | Mavi takıma forma/renk uygular. |
| `!kit status` / `!forma durum` | İki takımın seçili renklerini gösterir. |
| `!kit reset` / `!forma sıfırla` | İki takımı orijinal renklere döndürür. |

> **Not:** `!admin [reason]` / `!yetkili [sebep]`, adminlere yardım çağrısı gönderir; admin yetkisi gerektirmez ve bu nedenle admin komutları listesine dahil değildir.

## Premium Sistemi

Premium, oyunculara ayrılmış oda slotları sağlar.

- `!premiumver [id] [gün]` (İngilizce: `!grantpremium [id] [days]`) komutunu **yalnız owner** kullanabilir.
- Oyuncunun aktif Premium'u yoksa süre doğrudan verilir.
- Aktif Premium varsa iki seçenek sunulur: **1** mevcut süreye ekler, **2** bugünden itibaren yeni süre belirler.
- Yönetim listesindeki diğer kişiler owner'a özel Premium verme yetkisini **kazanmaz**.

Terminal komutları:

```bash
npm run premium -- get AUTH
npm run premium -- grant AUTH 30
npm run premium -- revoke AUTH
```

## Otomatik Maç Akışı

Akış, giriş yapmış ve AFK olmayan oyunculara göre belirlenir.

- Başlangıçta veya `!openbot` sonrasında: **0–3 oyuncu** → ısınma; **4–9 oyuncu** → little maç; **10 ve üzeri** → diziliş.
- Isınmadan little maça ilk geçiş **4 oyuncuyla**, **2v2** olarak gerçekleşir.
- Devam eden little maçta oyuncu sayısı **1**'e düştüğünde ısınmaya dönülür.

Başlangıç eşikleriyle devam eden maçın kuralları birbirinden farklıdır; bu nedenle birbirine karıştırılmamalıdır.

## Hesaplar ve Şut Barı

- Oyuncular auth üzerinden tanınır. Şifreyle korunan hesaba farklı auth ile başarılı giriş yapılınca yeni auth eskisinin yerine geçer; kariyer ve Premium korunur.
- Şut barında açılış sırasındaki joint yırtılmalarına karşı pre-roll hazırlığı varsayılan olarak **açık**, teşhis logları varsayılan olarak **kapalıdır**. Bu, desync'in asla olmayacağı anlamına gelmez.

## Kullanılabilir Komutlar

| Komut | Açıklama |
|---|---|
| `npm start` | Odayı başlatır |
| `npm run config:check` | Ayarları doğrular |
| `npm run db:setup` | Veritabanı yapısını oluşturur (varsayılan JSON sağlayıcısında zorunlu değildir) |
| `npm run db:setup:standalone` | Supabase'e özel kurulum |
| `npm run db:check` | Seçili veritabanı sağlayıcısını kontrol eder |
| `npm run db:smoke` | Canlı veritabanı duman testi çalıştırır |
| `npm run premium` | Premium oyuncuları yönetir ([Premium sistemi](#premium-sistemi)) |
| `npm run paketle` | Temiz dağıtım paketi oluşturur: `dist/ufeg-bot.zip` |
| `npm test` | Test paketini çalıştırır |
| `npm run perf:bench` | Oda performans testini çalıştırır |
| `npm run perf:soak` | Uzun süreli dayanıklılık testini çalıştırır |

## Temiz Dağıtım Paketi

```bash
npm run paketle
```

Çıktı `dist/ufeg-bot.zip` dosyasıdır. Temiz ZIP'te `.env`, Git geçmişi, kişisel veriler, loglar ve maç kayıtları bulunmaz. Bot çalıştırıldığında veri dosyaları oluşabilir; `REPLAY_ENABLED=true` ise maç kaydı alınabilir.

## PM2 ile çalıştırma (isteğe bağlı)

PM2, odayı arka planda çalışır durumda tutar ve çökerse yeniden başlatır. Projede hazır bir `ecosystem.config.cjs` dosyası bulunur. Süreç adı `PM2_APP_NAME` ile belirlenir (varsayılan: `ufeg-bot`).

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 logs ufeg-bot
```

İşe yarar PM2 komutları:

| Komut | Açıklama |
|---|---|
| `pm2 status` | Çalışan süreçleri listeler |
| `pm2 restart ufeg-bot` | Odayı yeniden başlatır (`.env` düzenlendikten sonra gerekir) |
| `pm2 stop ufeg-bot` | Odayı durdurur |

## Sık Sorulan Sorular

**Supabase veya harici bir veritabanı gerekli mi?**
Hayır. Varsayılan sağlayıcı JSON'dur (`DATABASE_PROVIDER=json`). Supabase, PostgreSQL, MySQL, SQLite ve MongoDB isteğe bağlıdır.

**`db:setup` çalıştırmam gerekir mi?**
Varsayılan JSON sağlayıcısıyla gerekmez; veriler ilk açılışta hazırlanır. Diğer sağlayıcılarda o sağlayıcının rehberini izle.

**Veritabanı sağlayıcısını değiştirirsem verilerim taşınır mı?**
Hayır. Sağlayıcıyı değiştirmek mevcut verileri otomatik taşımaz.

**İki oda için aynı Supabase projesini kullanabilir miyim?**
Supabase kullanıyorsan bot, kendine ait boş bir proje bekler. Her oda için ayrı proje oluştur.

**`.env`'i değiştirdim ama bir şey olmadı.**
Botu yeniden başlat. Değerler yalnızca açılışta okunur.

**Oda HaxBall oda listesinde görünmüyor.**
`ROOM_PUBLIC` varsayılan olarak `false`'tur. Odayı herkese açık listelemek için `ROOM_PUBLIC=true` yap ve yeniden başlat.

**`.env` dosyamı GitHub'a yüklesem olur mu?**
Hayır. `.env` gizli bilgiler içerir, asla paylaşılmamalı veya commit edilmemelidir. `.gitignore` içinde zaten yer alıyor.

## Proje Yapısı

```
├── assets/maps/        # Saha dosyaları (.hbs): maç, ısınma, penaltı, diziliş
├── config/             # Oda, kurallar, duyurular, dizilişler ve takım renkleri
├── database/           # Ortak veritabanı rehberi (README.md)
├── scripts/            # Kurulum, kontrol, Premium yönetimi, paketleme, performans testleri
├── src/
│   ├── commands/       # Oyun içi sohbet komutları
│   ├── football/       # Top fiziği, maç mantığı, oyuncular ve kurallar
│   ├── phases/         # Isınma, diziliş ve maç akışı aşamaları
│   ├── room/           # Oda callback'leri, oyuncular, moderasyon, tanılama
│   └── i18n/           # Türkçe / İngilizce dil desteği
└── index.js            # Giriş noktası
```
