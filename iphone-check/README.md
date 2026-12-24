# iPhone check

Opens a web page in the real iPhone Safari, inside Apple's iPhone simulator on
one of GitHub's Macs, and keeps photos of it.

## Use it

1. Actions > iPhone check > Run workflow. The button shows up once this is on
   the `main` branch.
2. Type a web address, the pages on it to photograph, and an iPhone model. Leave
   them as they are to check the Karrotxtwo profile page on an iPhone 11.
3. Open the run. It turns red if a page can be dragged sideways or has a broken
   picture. The photos are under Artifacts as `iphone-photos`, for 7 days.
   Each page has one photo of the whole phone, where Safari's welcome tip covers
   a corner, and then photos of the page itself from top to bottom.

**This repository is public, so the address and the photos are too.** Do not
type a private link, such as an invite.

## What it cannot do

- **It cannot run Minecraft.** The simulator has no App Store, and it only runs
  apps that were built for the simulator.
- It cannot test speed, touch feel, or the real camera, sound and battery. That
  still takes a real iPhone.
- It only opens pages that anyone can open. It does not sign in anywhere.

## Which Mac

A run takes about 10 to 20 minutes, most of it starting the iPhone. It uses one
of GitHub's Intel Macs, which are slow but were free when the newer ones had a
queue. GitHub drops a run that waits 15 minutes for a Mac. If that happens, run it
again and choose the other kind of Mac.

Safari sometimes freezes on these Macs. The check then opens it again and redoes
that page, up to 3 times, so a run can take longer than usual and still be fine.

## Cost

GitHub's Macs are free for public repositories. The same job in a private
repository uses up the monthly free allowance about ten times faster than Linux.

## On a Mac

With Xcode and Node 22 or newer:

```sh
sudo safaridriver --enable
node iphone-check/check.mjs https://karrotxtwo.vercel.app "/" "/#beta"
```
