---
slug: quran-video-export-specs
lang: en
title: Quran Video Export Settings: The Numbers That Matter
h1: Quran Video Export Settings: The Numbers That Actually Matter
desc: Resolution, frame rate, bitrate, audio levels and safe margins, with settings that keep Arabic text sharp after re-encoding.
kw: quran video export settings, video bitrate, arabic text sharp video, export mp4 settings, quran video resolution
published: 2026-12-07T16:35:00+02:00
hero: /img/articles/quran-video-export-specs.jpg
og: /img/articles/quran-video-export-specs-og.jpg
hero_alt: A laptop screen showing a video export dialog with settings fields, a printed checklist and a pen on a walnut desk, warm lamp light from the right, dark blue wall
hero_caption: Most blurred Arabic text is not a font problem. It is a bitrate problem.
cta: Start from settings that are already correct. -> /en/quran-video-maker/
related: quran-video-how-to-first-video, quran-video-maker-free-guide, quran-reels-generator-guide
---

# Quran Video Export Settings: The Numbers That Actually Matter

> You export a Quran video that looks perfect on your laptop, upload it, and the Arabic text turns to mush. Nothing is wrong with your font. The export settings threw away the detail the text needed. Here are the numbers that decide whether text survives.

Video compression is a budget. The encoder gets a fixed number of bits per second and spends them where it thinks the eye will look. Flat backgrounds cost almost nothing, so the encoder ignores them. Sharp edges, thin strokes and dense letterforms cost a lot, and when the budget runs out, the encoder blurs them.

Arabic script is unusually expensive to compress. Letters connect, strokes are thin and curved, and diacritics sit as small marks above and below the line. A bitrate that renders Latin text cleanly can turn Arabic into a grey smear. So the settings below are tuned for text, not for landscapes.

## Resolution: pick the short side, not the long side

People describe resolution by the number they see in the menu, which is usually the long side. What matters for text sharpness is the short side, because that is where a line of text has the fewest pixels to work with.

*Keep the short side at 1080 or above whenever text is on screen.*
| Frame | Short side | Long side | Good for |
|---|---|---|---|
| 1080 × 1920 vertical | 1080 | 1920 | Short-form feeds, stories |
| 1080 × 1080 square | 1080 | 1080 | Posts, carousels |
| 1920 × 1080 horizontal | 1080 | 1920 | Long-form, embeds |
| 720 × 1280 vertical | 720 | 1280 | Fast drafts only, text suffers |
| 2160 × 3840 vertical | 2160 | 3840 | Unnecessary for a first series |

Exporting 4K does not fix blur after upload, because the platform re-encodes your file to its own ladder and often serves a lower rung to viewers on mobile data. A clean 1080 file at a healthy bitrate beats a 4K file at a low one.

The short side is the number that travels: 1080 means 1080 pixels across the narrow edge, whatever the video's shape. Once you think in short sides, choosing a size becomes one decision instead of a table, and the table becomes a confirmation rather than a lookup.

## Bitrate: the number that decides whether text survives

This is where most Quran videos fail. A default preset often targets a bitrate that is fine for talking heads and too low for dense text. Raise it until the text stops shimmering, then stop.

*Two-pass encoding at a target bitrate gives more predictable results than a quality slider.*
| Content | Target bitrate (1080p) | Notes |
|---|---|---|
| Static text on flat background | 8–10 Mbps | Lower is often enough; check the smallest diacritics |
| Text over slow-moving footage | 12–16 Mbps | Motion steals budget from the text |
| Text over busy footage | 18–20 Mbps | Or replace the footage |
| Audio only (no text) | 4–6 Mbps | Text is the reason for the high numbers above |

Check the export at 100 percent zoom on the smallest diacritic in the frame. If the mark merges into the letter below it, the bitrate is too low. If it holds its shape, the setting is right, whatever the number says.

Bitrate is the budget the encoder has per second, and text is where a small budget shows first. If your platform lets you choose, take the higher option for a video that is mostly text on a flat background, and do not compensate by adding texture behind the words.

## Frame rate: 30 is enough

Thirty frames per second is the right default for a Quran video. Sixty frames doubles the data for motion you probably do not have, and it forces the encoder to spend half its budget on frames that look identical. Twenty-four is fine for cinematic footage but can judder when text scrolls.

Keep the frame rate constant. Variable frame rate files from phone recordings are a common cause of audio drift after editing, where the recitation slowly slides out of sync with the text.

Higher frame rates cost bitrate that would otherwise protect the text, and they buy nothing for a still image with a fade. Thirty frames per second is the sane default for this kind of video, and sixty is worth it only if something in the frame actually moves.

## Audio: where Quran videos get judged

Export audio as AAC at 192 kbps or higher, 48 kHz. Recitation carries a lot of detail in the upper midrange, and low-bitrate audio smears consonants in a way listeners notice even when they cannot name it.

- Peak level around −1 dB, so nothing clips after platform processing.
- No normalization that pumps the level up and down during the recitation.
- No fade-in on the first word. The recitation should start at full level.
- Mono is acceptable if the source is mono; do not fake stereo width.

> **The phone test** Play the export on a phone speaker at 40 percent volume. If the words are still distinguishable, the audio survives real viewing conditions. Laptop speakers flatter everything.

Viewers forgive a slightly soft picture and do not forgive a recitation that sounds thin or clipped. Check the audio on a phone speaker, not on headphones, because most of your audience will hear it that way. The editing side of this is covered in [editing on CapCut](/en/articles/quran-video-editing-capcut/).

## Colour and contrast

Text legibility depends on contrast more than on colour choice. A dark background with off-white text gives the encoder a clean edge to preserve. Mid-tone text on a mid-tone background compresses badly, because the difference between text and background is small enough that the encoder treats them as the same region.

If you want a reference for how much contrast is enough, the WCAG contrast guidance for web text is a reasonable starting point, even though it was written for screens rather than video. Aim well above the minimum, since video compression eats contrast.

Contrast is the setting that decides whether the verse is read or skipped, and it is the one setting you can check without any tool: look at the frame in daylight on a phone. If the text does not stand out immediately, raise the contrast rather than changing the colour.

## Container and codec

H.264 in an MP4 container is accepted by every platform, plays on every phone, and needs no explanation. H.265 gives smaller files at the same quality but is slower to encode and occasionally trips older upload pipelines. For a first series, H.264 costs you nothing that matters.

Keep the file name descriptive and stable. A folder of files called export_final_v3.mp4 is how a series loses track of which version was published.

The standard combination that plays everywhere is an MP4 container with H.264 video and AAC audio. Anything more modern may look better on your machine and fail on someone else's, and the failure is silent until a viewer tells you the video will not play.

## Two exports, one for each kind of viewer

Export a captioned version and a clean version. The captioned file is for feeds where people watch with sound off; the clean file is for embeds, for your own site, and for anyone who wants the recitation without text moving in front of it. Two exports from the same timeline take four extra minutes and double the places the video can be used.

Name them with a suffix that says which is which, so a month later you do not publish the captioned file on a page that already has its own headings.

The two viewers are the one watching on a phone with sound off, and the one listening with the screen in a pocket. The first needs the text large and readable; the second needs the audio clean and the levels even. A single export can serve both, but only if you check both conditions.

## Why text is the first thing compression destroys

Compression spends its budget on what moves and on what has fine detail. Arabic text on a plain background has almost no movement and a great deal of fine detail, so it is exactly the kind of content an encoder will simplify first. That is why a video looks sharp in the preview and soft after upload.

The practical consequence is that you should export for the text, not for the picture. A slightly higher bitrate, a slightly larger text size, and a background with less texture will all survive the second compression better than a beautiful gradient behind thin lettering.

## What each platform does to your file

Every platform re-encodes what you upload, and none of them keeps your original. The upload is a starting point, not the final file. Knowing this changes two decisions: export at the top of the acceptable range rather than the bottom, and avoid settings the platform will undo anyway.

Platforms also crop differently. A vertical video is safe almost everywhere; a square one is safe in some feeds and cropped in others. If you publish in more than one place, the vertical export is the one to keep as your master.

## Sizes for the places you actually publish

You do not need every size; you need the two or three you use. Decide which platforms you publish to this month, write their vertical and square requirements next to each other, and export only those. A folder of eight exports nobody posts is time you could have spent on the next verse.

Keep one master export at the highest quality you can afford. When a platform changes its preference, re-export from the project rather than upscaling an old file, because upscaling never recovers detail that compression already removed.

## File size, storage and the phone in your pocket

Large exports fill a phone quickly, and a full phone produces interrupted exports that look complete. If you work on a phone, export to the highest quality once, upload it, then move the file off the device before starting the next one.

Cloud storage is not a backup if the upload failed silently. Check that the file plays from the cloud location before you delete the local copy, and keep the project file either way.

## When to export twice

Export twice when the video is going to two audiences with different screens: a vertical for phones and a landscape for a website or a long-form platform. Export twice also when one version will be embedded somewhere you do not control, because you cannot assume the embed will re-encode kindly.

Do not export twice to compare two bitrates unless you are prepared to look at both on a phone in daylight. A comparison made on a desktop monitor at arm's length will tell you the opposite of what your viewers see.

## Naming files so you can find them

A file name is the cheapest index you will ever build. Include the verse reference, the platform, and the date, in that order, and never leave a file called final or final2. Six months from now the name is the only thing that will tell you which export is which.

The same discipline applies to the project file. If the export and the project share a name, you will always be able to re-export the right video, and you will never publish a file you cannot rebuild.

## The five-minute test before you upload

Watch the exported file on a phone, at arm's length, with the sound at the level you would use in a bus. Then ask three questions: can I read the smallest line, can I hear every word, and does it end cleanly. If all three are yes, upload it.

This test catches more than any settings guide, because it is the same test your viewer runs. And it takes five minutes, which is less than the time you would spend wondering whether the export was good enough.

## Loudness: why the same file sounds different everywhere

Platforms normalise audio to their own target, so a file that sounds loud on your computer may arrive quieter or louder elsewhere. The fix is not to push the level up but to leave headroom: a file with peaks well below the ceiling will be turned down rather than distorted.

For a recitation, that matters more than for music, because the voice is the whole content. Listen to the exported file at a fixed volume on two devices. If one is noticeably quieter, the problem is the export, not the platform.

If you cannot measure loudness, use one rule: leave the peaks clearly below the top of the meter, and never let the recitation touch it. A file with headroom survives normalisation; a file that is already at the ceiling does not.

## Subtitles: burned in or uploaded separately

Burned-in text is part of the picture and cannot be turned off, which is right for a short verse video and wrong for anything a viewer might want to read in their own language. Uploaded subtitles are switchable, searchable, and re-editable, and they survive a re-export.

The practical split: burn the Arabic verse into the picture, and upload any translation as a subtitle file. That way the verse always looks the way you designed it, and the translation can be corrected later without re-rendering.

## Colour after upload: what changes and what does not

Colour shifts come from two places: the colour space tag on your export, and the platform's own conversion. A tag the platform misreads produces washed-out or oversaturated results, and the fix is usually to export in the standard space rather than an exotic one.

The visible symptom in Quran videos is contrast: black backgrounds that look grey, and white text that looks dim. If that happens, check the colour space before you touch the brightness, because raising brightness to fix a tag makes the whole file worse.

## Exporting from a generator versus an editor

Generators hide the export settings and choose for you, which is fine for a draft and risky for a published file. Editors show you everything, which is slower and more reliable. The split that works is to draft in the generator and finish in an editor when the video matters.

If you only ever use a generator, find its export panel at least once and read every option. The defaults are chosen for file size, not for text, and one change to bitrate can be the difference between sharp and soft.

## Keeping the master, and why it matters later

A master is the best-quality export you made, kept untouched. Everything else is derived from it: platform versions, shorter cuts, re-uploads. Without a master, every new version is a copy of a copy, and the text degrades each time.

Store the master with the project file, and name it so it is obvious which one it is. When a platform changes its requirements, you will re-derive from the master instead of starting again, and the difference is an evening.

Keep the master on two devices if you can. A phone is replaced, a laptop is repaired, and the master is the one file that cannot be recreated without the original project. And name it master, so the next export does not overwrite it by accident. Two copies in two places is the whole backup plan you need for this work. And check both copies open before you trust them.

## When a platform refuses the file

A refusal is usually one of three things: a container the platform does not accept, a resolution outside its range, or an audio track it cannot read. All three are fixed by re-exporting to a standard combination rather than by re-uploading the same file.

Keep a known-good export preset for exactly this reason. When something is rejected, you export with the preset you know works, publish, and investigate later. Publishing on time is worth more than the perfect setting.

And one refusal has nothing to do with settings: a rights claim on the audio. If the file is rejected for a claim rather than a format, re-exporting will not help, and the answer is a recording you are allowed to publish. The three layers of that question are set out in [Quran copyright explained](/en/articles/quran-copyright-explained/).

## A short list of what not to change

Do not change resolution, bitrate, frame rate and audio level in the same export. If the result is worse, you will not know which change caused it, and you will spend the next three exports guessing. Change one setting at a time, on a video you can afford to re-export.

And do not chase the settings of a channel you admire. Their export was tuned for their content and their platform mix. Your text size, your background, and your audience decide more than their numbers do.

## A checklist you can reuse

1. Short side at 1080, frame rate 30, constant.
2. Bitrate at 10 Mbps for static text, 16 for moving footage.
3. Audio AAC 192 kbps, peaks at −1 dB, no fade-in.
4. Text at least 60 pixels, inside safe margins.
5. Watch the exported file on a phone before uploading.
6. Name the file with the slug and the date.

Run this checklist once per video and the settings stop being a decision. That is the point: the fewer choices you remake each time, the more videos you finish.

One more number worth knowing: a 40-second vertical video at 10 Mbps is about 50 megabytes. That is small enough to upload over a phone connection and small enough that a failed upload costs you two minutes, not an evening. If your file is ten times that, something in the settings is not doing what you think it is.

None of these settings make a good video. They only stop a good video from being ruined on the way out. Get them right once, save the preset, and spend the saved attention on the recitation, which is the part a viewer actually came for.

Save the preset under a name you will recognise in a year, and export every video from it. Consistency across a series looks more professional than any single clever setting.

Keep the preset with your project files, not in your head. Presets are the cheapest documentation a solo creator can keep.

> **About this article** Quran Reels collects and organises this material and shows its sources. A ruling belongs to the scholars: for a decision specific to your situation, ask a qualified scholar you trust.

If you are making your first video and this list feels long, start with the three that matter most: the text readable on a phone, the audio clean on a speaker, and the file plays to the end. The rest can wait for video two, as [the ninety-minute first video](/en/articles/quran-video-how-to-first-video/) sets out.

## FAQ

**Why does my Arabic text blur after uploading?**

Almost always bitrate. Text has sharp edges that a low bitrate cannot preserve. Raise the target bitrate to 10 Mbps or more for static text and check the smallest diacritic at 100 percent zoom.

**Should I export Quran videos in 4K?**

No. Platforms re-encode and often serve a lower resolution to mobile viewers. A clean 1080 file at a good bitrate looks better than a 4K file at a low one.

**What frame rate is best?**

30 fps, constant. Sixty doubles the data for no visible gain with mostly static content, and variable frame rate causes audio drift.

**What audio bitrate should I use?**

AAC at 192 kbps or higher at 48 kHz, with peaks around −1 dB so platform processing does not clip the recitation.

**Does the file format matter?**

H.264 in MP4 is the safest choice. H.265 is smaller but slower and less reliably supported by older upload pipelines.

## References

1. YouTube Help. (2026). *Recommended upload encoding settings*. Google. [https://support.google.com/youtube/answer/1722171](https://support.google.com/youtube/answer/1722171)
2. YouTube Help. (2026). *Upload videos*. Google. [https://support.google.com/youtube/answer/6375112](https://support.google.com/youtube/answer/6375112)
3. World Wide Web Consortium. (2023). *Web Content Accessibility Guidelines (WCAG) 2.1: Contrast minimum*. [https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html)
