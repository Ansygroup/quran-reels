---
slug: prayer-times-calculation-guide
lang: en
title: How Prayer Times Are Calculated: Why Two Apps Disagree
h1: How prayer times are calculated: angles, methods, and why two apps disagree
desc: Fajr and Isha angles, the Asr shadow factor, high-latitude rules, and how to check your own timetable in five minutes.
kw: prayer time calculation, fajr angle 18 degrees, isha angle calculation, asr shadow factor, prayer times high latitude, calculation method MWL ISNA, why prayer times differ
published: 2026-12-07T18:20:00+02:00
hero: /img/articles/prayer-times-calculation-guide.jpg
og: /img/articles/prayer-times-calculation-guide-og.jpg
hero_alt: A printed prayer timetable pinned beside a window with soft morning light, a pair of reading glasses resting on the paper
hero_caption: The timetable is a calculation, not a measurement. Knowing which parts are chosen explains the differences.
cta: Turn a page of Quran into a calm video -> /en/quran-video-maker/
related: quran-memorization-planner, memorize-quran-fast-guide, reciters-for-memorization, quran-video-maker-free-guide
---

# How prayer times are calculated: angles, methods, and why two apps disagree

> Most confusion about prayer times is not about religion. It is about inputs: an angle someone chose, a shadow factor a school prefers, a timezone the phone guessed. This guide opens the calculation, shows the real numbers each method uses, and tells you what to do when two timetables for the same city disagree.

Two apps, one city, one day. The Fajr times differ by twelve minutes and the Isha times by twenty. Neither app is broken, and neither is lying. They are answering the same question with different inputs, and once you see the inputs the disagreement stops being mysterious.

This guide is about the machinery, not about scoring points between methods. The religious obligation is to pray within the time the Lawgiver set, and the times are known from signs in the sky. Everything a phone does is an attempt to predict those signs. Predicting is useful, and prediction has choices built into it.

## What a prayer-time app is actually computing

An app is not measuring the sky. It takes your latitude and longitude, computes the position of the sun for every minute of the day, and then solves for the moments when the sun reaches certain configurations. Sunrise and sunset are one kind of solution. Twilight angles are another. The Asr shadow is a third.

That is why the app works offline and why it works for next Ramadan. It is arithmetic on a sphere, done in advance. The only live inputs are your coordinates, your timezone, and the method you selected. Change any of the three and every number changes.

The Pray Times reference documentation describes the day as eight points: Fajr, sunrise, Dhuhr, Asr, sunset, Maghrib, Isha, and midnight. Each point is defined by a solar event or by a relationship to another point. Midnight, for example, is defined as the midpoint between sunset and Fajr, or between sunset and sunrise, depending on the convention used.

## The five solar events behind the five prayers

Dhuhr begins when the sun passes its highest point and starts to decline. Before that moment there is no Dhuhr, because the shadow has not yet turned. This is the one time that does not depend on an angle choice at all, which is why Dhuhr rarely causes arguments.

Asr begins when the shadow of an object reaches a stated multiple of its height, measured after the noon shadow is accounted for. Maghrib begins when the disc of the sun has fully disappeared. Isha begins when the red twilight has gone. Fajr begins when the true dawn light spreads across the horizon, not when the first vertical column of light appears.

Notice which of these are observable and which are not. Sunset is sharp: either the disc is visible or it is not. Twilight is gradual, and the moment it ends is a judgement. That single fact explains why the Fajr and Isha rows of two timetables differ far more often than the Maghrib row.

## Where the numbers come from: the twilight angle

To turn a gradual twilight into a time, calculators use the depth of the sun below the horizon, expressed in degrees. When the sun is 18 degrees below the horizon, the sky is considered dark enough that the red twilight has gone. When it is 15 degrees below, the sky is still lighter. A larger angle means a later Isha and an earlier Fajr, because you are waiting for a darker sky.

This is the single most consequential number in the whole calculation. It is not a physical constant like the speed of light. It is a convention, chosen by scholars and survey authorities who observed the sky in their regions and picked a value that matched what they saw.

The documentation of the AlAdhan calculation service makes the structure plain: a method is typically made up of a Fajr angle, a Maghrib angle or a number of minutes after sunset, and an Isha angle or a number of minutes after Maghrib. Most methods specify only Fajr and Isha, and take sunset itself as Maghrib.

The same angle produces a different clock time as the year turns, because the sun's path changes. In June at a mid-latitude, the sky stays light long after sunset, so a deep twilight angle can push Isha past midnight or remove it entirely. In December the same angle arrives early. This is why a summer timetable and a winter timetable look like they were made by different people: they were made by the same arithmetic on a different sky.

## The real numbers each method uses

Here are the published parameters, taken from the AlAdhan methods endpoint, which lists the angle each authority specifies. These are the numbers behind the method names you see in an app's settings.

*Published parameters for common calculation methods, from the AlAdhan methods endpoint.*
| Method | Fajr | Isha |
|---|---|---|
| Muslim World League | 18° | 17° |
| Islamic Society of North America (ISNA) | 15° | 15° |
| Egyptian General Authority of Survey | 19.5° | 17.5° |
| Umm Al-Qura University, Makkah | 18.5° | 90 minutes after Maghrib |
| University of Islamic Sciences, Karachi | 18° | 18° |
| Gulf Region | 19.5° | 90 minutes after Maghrib |
| Kuwait | 18° | 17.5° |
| Qatar | 18° | 90 minutes after Maghrib |
| Singapore (MUIS) | 20° | 18° |
| Turkey (Diyanet) | 18° | 17° |
| Morocco | 19° | 17° |
| France (UOIF) | 12° | 12° |

Read the table slowly and the disagreements become arithmetic. Two cities using MWL and ISNA will differ at Fajr because 18 degrees is a darker sky than 15, so MWL's Fajr comes earlier. They will differ at Isha for the same reason in reverse, because MWL waits for a darker sky than ISNA does.

The French method is the outlier that makes the point best: 12 degrees is a very light sky, chosen for a country where the sun in summer barely reaches the deeper angles. It is a deliberate compromise, not an error, and it produces a much earlier Isha than a visitor from Karachi would expect.

Two practical notes about the table. First, several authorities use minutes instead of an angle for Isha, and a fixed interval and an angle will diverge across the year even at the same city. Second, some methods add small fixed offsets on top of the base calculation, a minute or two at Maghrib, a few at Fajr. Those offsets do not appear in the table because they are tuning, not method.

## Why the angle is not a fixed physical fact

It is tempting to ask which angle is scientifically correct. The honest answer is that the question is partly observational and partly conventional. Astronomers can tell you exactly how far below the horizon the sun is at any moment. They cannot tell you the moment at which the remaining glow stops counting as twilight for the purpose of prayer, because that is a judgement about a sign, not a measurement of a photon.

This is also why the same authority can use different angles in different climates. A value that matches observation in Mecca may not match observation in Aberdeen in June, where the sun never gets deep enough below the horizon to reach it.

For a reader, the practical consequence is simple: do not hunt for the objectively true angle. Use the method of the authority closest to where you live, as the AlAdhan documentation itself advises, because they computed their angles for their own latitude and convention. Then stop comparing.

## Asr: the shadow factor, where the schools differ

Asr is the one row where the difference is not an angle at all. It is a juristic choice about which shadow length marks the start of the prayer, and it produces differences far larger than any twilight angle, sometimes an hour or more in summer.

A fatwa on IslamWeb sets out the positions plainly: the majority of jurists, the Malikis, Shafi'is, Hanbalis, and the two companions of Abu Hanifa, held that Asr begins when the shadow of everything equals its own length, excluding the noon shadow. The well-known position of Abu Hanifa is that it begins when the shadow equals twice the object's length, again excluding the noon shadow. The fatwa adds that the majority position is the preponderant one.

It also flags the detail most people miss: the noon shadow must be subtracted. A stick's shadow equalling its height is not enough if some shadow was already present at noon. What counts is the shadow equal to the object's height in addition to the noon shadow, which is the shortest shadow of that day. This is why a person who tests the shadow at three in the afternoon may conclude the adhan is late when the timetable is applying the rule correctly.

The same fatwa notes that the entry of Asr ends the time of Dhuhr, and that delaying Dhuhr deliberately until Asr enters is not permitted according to most scholars. Asr itself continues until the sun yellows, and then is a time of necessity until sunset.

We are naming the difference rather than choosing for you. If your city's timetable follows the Hanafi convention, its Asr will be markedly later, and that is a juristic position, not a bug. Follow the convention of your community, and know what the other number means when you see it.

If you want to see the difference yourself, pick a day in June and compute Asr in the same city under both conventions. The gap will be large enough that no amount of rounding explains it. That is the clearest demonstration available that Asr is a juristic question wearing the clothes of a calculation.

## Maghrib and Isha: degrees or minutes

Some methods do not use an angle for Isha at all. Umm al-Qura, the Gulf Region, and Qatar use a fixed interval after Maghrib, typically 90 minutes. Portugal's method uses 77 minutes, and Jordan's adds a few minutes to both Maghrib and Isha. This is a deliberate simplification: at low latitudes near Mecca, the interval is stable enough through the year that a fixed number works well.

The consequence is that a fixed-interval method travels badly. Ninety minutes after sunset is a reasonable proxy for Isha in Mecca. In northern Europe in June, it is nothing of the kind, because the twilight itself lasts far longer than ninety minutes.

Maghrib is usually simply sunset, which is why the Maghrib row of two timetables in the same city almost always agrees. Some authorities add one to five minutes as a safety margin. That is a tuning decision, and the AlAdhan documentation notes that countries commonly tune the base calculation by a few minutes in either direction.

## Where twilight never ends

Above roughly the 48th parallel, in summer, the sun may never descend far enough below the horizon for the sky to darken fully. The angle-based method then has no solution: there is no moment when the sun is 18 degrees below the horizon, so there is no Isha by that rule.

A fatwa on this exact situation gives a clear instruction. If the red twilight does not disappear until dawn breaks in the east, as happens in some lands near the northern pole, then estimate the Isha in proportion to the nearest city where the twilight does disappear. In other words: use a geographical reference point, not a guess.

The same fatwa is careful about a different case. People in the north-west of the United States asked whether they could pray Isha an hour and a half after Maghrib, because their timetable put Isha at 11:30 pm and that was causing hardship. The answer was no: the time of Isha begins when the red twilight disappears, and where it does disappear, hardship alone does not license moving the prayer.

That distinction is worth keeping. A missing sign is a case with its own ruling. A difficult but present sign is not. Apps handle the first case with settings named things like 'angle-based', 'one-seventh', 'middle of the night', or 'nearest city', and those settings exist because the case is real, not because developers enjoy options.

## Timezones, daylight saving, and the hour that vanishes

A whole hour of error is almost always a timezone problem. A few minutes is almost always a method problem. Learning to read the size of the discrepancy saves hours of pointless comparison.

Phones get this wrong in predictable ways. A device set to automatic timezone may still be on the old zone after travel. A city near a timezone border may be assigned the neighbouring zone. A country that changes its daylight saving rules may leave the phone's database out of date.

Before blaming the calculation, check three things: the city in the app, the timezone on the phone, and whether daylight saving is on or off where you actually are. Then compare the magnitude of the difference and act accordingly.

There is also the question of rounding. Some timetables round up to the next minute for safety, some round to the nearest minute, some truncate. Over a year that produces a scatter of one-minute differences that people notice and then misattribute to the method. If your two apps differ by a single minute at Maghrib, you are looking at rounding, and there is nothing to fix.

## What the scholars say about trusting a timetable

Two fatwas answer the practical question directly. In one, about a European town where the mosque sold a yearly timetable that differed from websites by up to fifteen minutes, the answer began from the principle that prayer times are known by the cosmic signs the Law has made their markers, and that a timetable which contradicts those signs is not to be followed.

It then gave an order of preference. If you cannot verify the signs yourself and the timetables differ, take the timetable issued in the city where you live, if its authors are trustworthy Muslims, because they usually know their own city better. If there is none, there is no harm in taking one of the timetables issued by reliable bodies such as the Muslim World League or Al-Azhar. And the difference between them does no harm unless one is shown to contradict the legal signs.

It even allowed choosing the timetable that fits your study schedule, since those bodies only produced their tables through expertise. That is a notably relaxed answer, and it fits the principle that a person is not required to carry more than they can.

The second fatwa, about a traveller in Turkey who found the adhan late and did not know when to stop eating, distinguished between trusted and untrusted tables. A timetable adopted by trustworthy scholars is acted upon and relied upon, unless it is shown to contradict the legal signs. An unknown timetable, whose author is not known and which no trustworthy scholar has adopted, may be used to get a rough sense of the time but is not to be relied on completely.

That is a workable standard for a phone. A method with a published name, published angles, and an issuing authority behind it is in the first category. A free app with a spinning dial and no stated method is in the second.

## Checking your own timetable in five minutes

1. Open the app settings and find the named calculation method. If there is no named method, treat the app as a rough aid only.
2. Confirm the city and coordinates. Type the city by name rather than trusting automatic location.
3. Check the phone's timezone and daylight saving state against the place you are actually in.
4. Compare the Maghrib row with a known local timetable. Maghrib should match within a minute or two if both use sunset.
5. Compare Fajr and Isha. A difference of ten to twenty minutes here is a method difference, not an error.
6. Compare Asr only after checking whether either timetable follows the Hanafi shadow factor of two.
7. Watch the sky once: note the moment the disc disappears at Maghrib, and the moment the red glow is gone at Isha.
8. Write the method name and any offset in a note on your phone, and stop re-checking every day.

The seventh step is the one almost nobody does, and it is the one that settles the matter. A single evening spent watching the western horizon teaches more than a month of comparing apps, because after it you have a reference of your own.

## Common mistakes, in order of how often they cause trouble

The first is an old city in the settings. This produces a completely wrong set of times with no warning, and it is the single most common cause of a timetable that looks absurd.

The second is comparing two methods and treating the later time as safer. Later is not always safer. A later Fajr is safer for someone finishing suhoor, but it risks praying Fajr after its time has begun, which is a different problem. Later Isha is safer for someone unsure whether the twilight has gone, but it risks praying Isha after midnight on the conventions that end its time there.

The third is applying a high-latitude setting in a city that does not need it. If the twilight does disappear where you live, an estimation setting will move your Isha to a time with no basis in your sky.

The fourth is using a fixed-interval method away from its home region. Ninety minutes after sunset is a good rule in Mecca and a bad one in Stockholm, and the app will not warn you.

The failure pattern is the same wherever a tool does the arithmetic: the output looks precise, so nobody checks the input. That is why the inheritance guides insist that a calculated share is a starting point and not a ruling, as in [the inheritance calculator walkthrough](/en/articles/islamic-inheritance-calculator-guide/).

## A timetable is a tool, and tools have settings

Once you know that a timetable is built from four inputs, the arguments about it shrink. Latitude and longitude decide the geometry. The method decides the angles. The school decides the Asr shadow. The timezone decides how those are printed as clock times.

The discipline that follows is simple. Use one trusted method for your city. Know its name and its angles. Check the sky once. Ignore the rest.

If you are building a habit around the prayer times, the hour after Fajr is the one most worth protecting, and a [week-by-week memorization planner](/en/articles/quran-memorization-planner/) is a practical way to put that hour to work. If you listen to a reciter on the way to work, the notes on [choosing a reciter for memorization](/en/articles/reciters-for-memorization/) apply to listening as much as to memorizing. And if you want to turn a quiet stretch after Isha into something published, the [Quran video maker](/en/quran-video-maker/) starts from a single page of text.

And when you ask a mosque about its timetable, ask about the method rather than the number. A question like 'which method do you use, and do you follow the Hanafi Asr?' gets you a real answer in one sentence. A question like 'why is your Fajr ten minutes late?' gets a shrug, because the person at the desk usually did not compute the table, they received it.

Most mosques in a city use one table printed by a local authority, and that table is repeated across a hundred walls. Knowing this saves you from imagining a conspiracy of disagreement where there is only one calculation, printed many times, plus your phone using a different one.

> **Note** Quran Reels collects and organises this material and shows its sources. Rulings belong to scholars: for your own case, ask a trusted scholar. This article is for general understanding, not a fatwa.

Two other tools in the same family deserve the same suspicion. The compass that points to the qibla has its own accuracy limits on a phone, set out in [the qibla compass guide](/en/articles/qibla-compass-accuracy/), and the window you are aiming at when you pray at dawn is described in [the morning adhkar guide](/en/articles/morning-adhkar-english/).

## FAQ

**Why do two prayer apps show different Fajr times for the same city?**

Most often because they use different twilight angles. The Muslim World League uses 18 degrees and ISNA uses 15, and a larger angle means a darker sky, so the Fajr is earlier. A difference of ten to twenty minutes is usually a method difference, not an error.

**Which calculation method should I use?**

Use the method of the authority closest to where you live, because its angles were computed for that latitude and convention. Where a local mosque issues a timetable from trustworthy scholars, that takes precedence.

**Why is Asr sometimes an hour later in one timetable?**

Because of the shadow factor. The majority of jurists use a shadow equal to the object's height; the well-known Hanafi position uses twice the height. Both exclude the noon shadow.

**What do I do where the twilight never disappears in summer?**

Estimate Isha by reference to the nearest city where the twilight does disappear, as the fatwa states. Hardship alone does not license moving the prayer where the twilight does disappear.

**Do I have to repeat prayers offered on a wrong timetable?**

If you relied on a timetable adopted by trustworthy scholars, or made a genuine effort with the means available, the difference does not invalidate the prayer. If you neglected an available means of checking, that is a different case and worth asking a scholar about.

## References

1. AlAdhan. (n.d.). Prayer time calculation methods. [https://aladhan.com/calculation-methods](https://aladhan.com/calculation-methods)
2. AlAdhan. (n.d.). Methods endpoint (published calculation parameters). [https://api.aladhan.com/v1/methods](https://api.aladhan.com/v1/methods)
3. Hamid, Z. (n.d.). Prayer times calculation. Pray Times. [http://praytimes.org/calculation](http://praytimes.org/calculation)
4. IslamWeb. (2004). The difference in timetables regarding prayer times (Fatwa No. 54171). [https://www.islamweb.net/ar/fatwa/54171/](https://www.islamweb.net/ar/fatwa/54171/)
5. IslamWeb. (2009). Ruling on praying Asr when the shadow of a thing equals its length (Fatwa No. 117832). [https://www.islamweb.net/ar/fatwa/117832/](https://www.islamweb.net/ar/fatwa/117832/)
6. IslamWeb. (2004). Praying Isha early in lands where twilight disappears late (Fatwa No. 50117). [https://www.islamweb.net/ar/fatwa/50117/](https://www.islamweb.net/ar/fatwa/50117/)
7. IslamWeb. (2014). A resident outside his country and how to know prayer times (Fatwa No. 275260). [https://www.islamweb.net/ar/fatwa/275260/](https://www.islamweb.net/ar/fatwa/275260/)
