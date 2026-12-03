# Running an audio batch — handover guide

For the owner, and for whoever covers the work while the owner is away. It explains how lesson recordings are prepared and put on the site, including removing silence and prayer breaks.

**This guide contains no passwords or keys.** How to log in to Cloudflare is covered in step 1 and in `docs/handover.md`.

---

## Quick sheet

**Purpose:** turn lesson recordings (mp3, wav and so on) into small m4a files with one even volume, put them on the site, and register them as **unpublished** lessons that you review in the portal and then publish.

**Time:** about 10 minutes of conversion per 80-minute lesson. For 35 files allow one to two hours, and leave the computer running.

**The whole path:**
1. Scan the files: `scan`
2. Trial on two files: `convert --only`
3. Convert: `convert`
4. Remove silence: `gaps`
5. Check: `check`
6. Upload: `upload`
7. Register: `register`
8. Verify: `verify`
9. Review in the portal, then Publish

**Two rules:**
- **Do not publish before you have listened to samples.** The tool proposes; a person decides.
- **When in doubt, stop.** Leave the lesson as a draft and ask the owner. Waiting costs nothing; cutting speech out of a lesson costs a lot.

**What your mistakes cannot break:** your original files are never changed (except by the `cut` command, which keeps a copy first), every step can be repeated, and nothing reaches visitors until you press Publish.

---

## 1. Before you start

Commands are run in **Git Bash** from the repository folder (the one that contains `tools` and `docs`). Copy them one line at a time. A line starting with `#` is a comment.

**1.1 Check the tools** (each command has an expected result):
```bash
node --version             # must show v20 or newer
ffmpeg -version            # shows a version number
ffprobe -version           # likewise
npx wrangler whoami        # must list d1 (write) and workers_r2 (write)
```
- If it says `ffmpeg: command not found`: install ffmpeg (a "full build") and add its `bin` folder to PATH, then close Git Bash and open it again.
- If the two permissions are missing from `whoami`: see "Login problems" in section 5.

**1.2 The repository is up to date:** `git pull`, or unzip the latest zip and enter its folder.

**1.3 The recordings folder:** put all the new files in one folder and write its path with forward slashes: `"D:/recordings/new"` (Arabic file names are fine).

**1.4 The computer:** keep it plugged in and do not let it sleep during conversion.

---

## 2. File names

The tool reads the name in this form:

`<4-digit number><title> <day>-<month>-<Hijri year>هـ [تكملة].<extension>`

Example: `0149صحيح مسلم30-2-1448هـ.mp3`, meaning: the number `0149`, then the title «صحيح مسلم», then the Hijri date `30-2-1448`.

- Names containing «صحيح مسلم» go to the **Sahih Muslim** series as «الدرس N» (N is the number).
- Anything else goes to the lectures section, **unnumbered**, with the file name as its title.
- The second file of the same lesson carries the word **«تكملة»** and becomes "part two" (the first file is part one).
- The Hijri date is converted to Gregorian automatically.

---

## 3. The steps

### 3.1 Scan (`scan`): changes nothing
```bash
node tools/audio_batch.mjs scan --dir "D:/recordings/new"
```
**What you should see:**
```
4 files in the folder: 4 recognised (3 lessons, 2 are parts), 0 not recognised
  status: 4 new
```
- **`!!` warnings**, such as `1448-5-1 is a Monday, not a usual lesson day`: an unusual teaching day. Check the date in the file name; if it is right, ignore the warning.
- **`CONFLICT`:** the database already has a lesson with the same number or date under another number. A real example:
```
CONFLICT sahih-muslim-0202: sahih-muslim-0173 already registered for this lesson or date;
use --replace sahih-muslim-0173 if it is the same recording numbered differently
```
Read the message. If the old lesson is this same recording with the wrong number, use `--replace` at registration (step 3.7). If not, correct the number in the file name or in `manifest.csv`.

**The sheet `tools/audio_batch_work/manifest.csv` is written.** Open it in Excel and review the **title**, the **section** and the **status**. Status is `published` (appears after Publish), `draft`, or `skip` (left out). Save it as **CSV UTF-8** and do not rename the columns. (The columns are explained in the appendix.)

### 3.2 Trial on two files
```bash
node tools/audio_batch.mjs convert --only sahih-muslim-0301,sahih-muslim-0302
```
**What you should see:**
```
  sahih-muslim-0302: 6.7 MB -> 2.6 MB, 7 min  (17 s)  [1/1]
converted 1, already done 0; saved 4.1 MB against the originals.
```
**Listen** to the two files in `tools/audio_batch_work/m4a/`. Is the voice clear? Is the volume right? No crackling or dropouts? If you are not satisfied, stop and ask the owner: the settings can be changed.

### 3.3 Full conversion (`convert`)
```bash
node tools/audio_batch.mjs convert
```
- It is slow: see the time in the quick sheet. You can stop with `Ctrl+C` and run the same command again; **finished files are kept**.
- Output goes to `tools/audio_batch_work/m4a/`: mono, 48 kbps, even volume, starts playing at once.
- **If a single file shows no progress for 30 minutes:** `Ctrl+C`, run the command again, and tell the owner.

### 3.4 Removing silence and prayer breaks
This is the most delicate step and has its own section: **section 4**. Do it before the check.

### 3.5 Check (`check`)
```bash
node tools/audio_batch.mjs check
```
**What you should see when everything is fine:**
```
all 4 files look continuous (no silent stretch of 2+ minutes at the start/end or 3+ minutes inside).
This is a safety net, not a listening test.
```
If it reports silence, go back to section 4. Remember: the check is a safety net, not a substitute for listening.

### 3.6 Upload (`upload`)
```bash
node tools/audio_batch.mjs upload
```
**What you should see:**
```
  uploaded sahih-muslim-0301 -> audio/f23fc07019f1e946.m4a (2.6 MB)
  ...
uploaded 4.
```
It uploads to storage (R2) under fixed names derived from the file's content, so uploading again does no harm.

### 3.7 Register (`register`)
Two steps: preview, then do it.
```bash
node tools/audio_batch.mjs register --dry-run      # shows the plan only
node tools/audio_batch.mjs register --yes          # does it
```
**What you should see:**
```
4 new lesson(s), 0 replacing a mis-numbered one, 0 already registered (skipped).
registered. Open the portal: the lessons are under the unpublished changes. Listen to a few, then Publish.
```
- If you had a `CONFLICT` in step 3.1 and are sure it is the same lesson, add `--replace <old id>` to both commands.
- **Running it twice is safe:** it says `nothing to register`.

### 3.8 Verify (`verify`)
```bash
node tools/audio_batch.mjs verify
```
**What you should see:** `4/4 lessons verified (0.3 hours of audio).` A file `report.csv` is written with the link, length and size of each lesson. Any non-empty `problem` means a missing file: upload again, then register.

### 3.9 Review in the portal, then Publish
1. Open `admin.drwasiullah.com`, then «النشر»: the lessons are among the unpublished changes.
2. Open several lessons and **listen** (start, middle and end).
3. Correct what is needed in the portal: the title, the **chapter** (optional), the status.
4. «النشر» then «نشر الآن». After two minutes open a lesson on the public site and play it.

### 3.10 When you finish
- Fill in the **batch log** (at the end of this guide).
- Keep the original files somewhere safe; the tool never deletes them.
- Do not delete `tools/audio_batch_work` until you have checked the site; it holds the work state needed to repeat any step.

---

## 4. Silence and prayer breaks

Some recordings contain a long silence: an empty beginning, a prayer break, or waiting. We remove it so the student hears the lesson continuously. **The tool proposes the cut; the decision is yours after listening.**

### What is cut and what is never cut
- **Cut:** a quiet stretch of **a minute or more** that you listened to and found no speech in.
- **Never cut:** any stretch with **speech** in it, even quiet speech (a student's soft question, or the Sheikh reciting quietly).
- **When in doubt:** do not cut. Leave the stretch, set the lesson to draft, and ask the owner.

### The steps
**1. The report** (changes nothing):
```bash
node tools/audio_batch.mjs gaps
```
**What you should see:**
```
  sahih-muslim-0301: quiet for 1.7 min at 0:04:00-0:05:40 -> remove 0:04:02-0:05:39
  sahih-muslim-0302: quiet at the START for 3.3 min (0:00:00-0:03:20) -> trim_start = 0:03:19
```
- `remove` = silence in the middle (a break), `trim_start` = an empty beginning, `trim_end` = an empty ending.
- The tool keeps one and a half seconds of silence on each side, so the speech resumes after a natural pause.
- If it says `no quiet stretch of 60+ seconds in any file.` there is nothing for you to do here.

**2. Listening samples:**
```bash
node tools/audio_batch.mjs gaps --clips
```
Short clips are written to `tools/audio_batch_work/gap_clips/` for every edge: ten seconds before the edge and ten after. **Listen to each file:**
- a file `..._from-...`: you should hear **speech, then silence**, meaning the lesson stops;
- a file `..._to-...`: you should hear **silence, then speech**, meaning the lesson resumes;
- if you hear speech in the middle of the silence, that stretch **must not be cut**.

**3. Write the decisions** (after listening, if all are sound):
```bash
node tools/audio_batch.mjs gaps --apply
```
The proposals are written into the `trim_start`, `trim_end` and `remove` columns of `manifest.csv`. **Open it and look at them.** To edit by hand: the format is `4:02` (minutes:seconds) or `1:05:30` (hours:minutes:seconds); removed stretches are written `0:04:02-0:05:39` and separated by `;`. The times are positions in the **original file**.

**4. Convert again** (it redoes only what changed):
```bash
node tools/audio_batch.mjs convert
```
**What you should see:**
```
  sahih-muslim-0301: 8.2 MB -> 2.6 MB, 7 min  ( removed 1 stretch(es), 2 min)
  sahih-muslim-0302: 6.7 MB -> 1.4 MB, 4 min  (trimmed 0:03:19 – end)
```

**5. Confirm the silence is gone:**
```bash
node tools/audio_batch.mjs gaps
```
It should say: `no quiet stretch of 60+ seconds in any file.`

**6. Listen to the joins:**
```bash
node tools/audio_batch.mjs seams
```
It produces a twenty-second clip around each join in `tools/audio_batch_work/seam_clips/`, with the join at the tenth second. **Listen:** you should hear the Sheikh stop, a short pause of about three seconds, then continue. If a word or sentence is cut in the middle, the join is bad: adjust the times in `manifest.csv` or leave that stretch uncut.

### A long empty start: the alternative (`cut`)
If you want to cut the **original file itself** (for example 35 minutes of blank at its start), write a text file with one line per file, the id then the time, such as `tools/audio_batch_work/trims.txt`:
```
sahih-muslim-0302 3:20
```
then:
```bash
node tools/audio_batch.mjs cut --trims tools/audio_batch_work/trims.txt
```
**What you should see:**
```
  sahih-muslim-0302: 0:07:20 -> 0:04:02 (cut 0:03:18 from the start; 2 s of lead-in kept)
cut 1 file(s). Originals are safe in .../_originals_before_cut.
```
The original is moved to `_originals_before_cut` and the cut copy takes its place; then run `convert` (it redoes only the cut files). **Do not use this method and `gaps --apply` for the same file.**

---

## 5. If something goes wrong

**Every stage can be repeated:** finished work is skipped (its state is in `tools/audio_batch_work/state.json`), and `convert --force` redoes conversions.

**`ffmpeg: ... is it installed and on PATH?`**
Install ffmpeg and add it to PATH, then open a new Git Bash and check with `ffmpeg -version`.

**Login problems (`Authentication error [code: 10000]`)**
The tool talks to Cloudflare through `wrangler`. Scan and verify only need to read the database, upload needs R2 write, and register needs **D1 write**.
```bash
npx wrangler whoami
[ -n "$CLOUDFLARE_API_TOKEN" ] && echo "a token is set" || echo "no token set"
```
- If a token is set in the session (an old one, or for another purpose), it overrides your login and lacks D1 permission: run `unset CLOUDFLARE_API_TOKEN` and try again.
- If you are logged in with the browser but `d1 (write)` and `workers_r2 (write)` are not listed: `npx wrangler logout`, then `npx wrangler login`, and accept **all** the permissions.
- After fixing, run the same command again: the failed command changed nothing.

**Registration stopped halfway, or the connection dropped**
Run `register --yes` again: it never duplicates or deletes anything.

**`CONFLICT`**
See step 3.1.

**A blank or silent file**
Leave it out (`status` = `skip`), tell the team to send a good copy, and run `scan --force` when it arrives.

**A wrong lesson appeared after registering**
Before Publish: edit it or hide it in the portal (its status). After Publish: hide it, then publish again. Unused files left in R2 do no harm and cost pennies.

**Undoing a whole batch**
Hide its lessons in the portal, or ask the owner for the SQL saved in `tools/audio_batch_work/register.sql`.

---

## Batch log

Copy this template for every batch and fill it in:

- Date:
- Who did it:
- Files received / registered / left out:
- Total length (hours):
- Lessons with silence removed (and the times):
- Lessons left as drafts, and why:
- Problems I met and how I solved them:
- Date of Publish, and did I check the public site?

---

## Appendix: the columns of `manifest.csv`

- `file`: the original file name.
- `series`, `seq`, `part`, `id`: the series, number, part and id (filled automatically).
- `numbered`: whether it is numbered.
- `title`: the title shown on the site.
- `hd`, `date`: the Hijri and Gregorian dates.
- `section`: the chapter inside the series (optional).
- `trim_start`, `trim_end`, `remove`: cutting and removal (see section 4).
- `status`: `published`, `draft` or `skip`.
- `action`: `new`, `conflict` or others (set by the tool).
- `note`: the tool's note.

**What the conversion does:** mono sound, AAC at 48 kbps (an m4a file), one even loudness (-16 LUFS), an index at the front so it starts at once, and the old file's tags removed. About 22 MB per hour of lesson.

**References:** `docs/audio-batch.md` (the full technical reference) and `docs/handover.md` (where each account lives).
