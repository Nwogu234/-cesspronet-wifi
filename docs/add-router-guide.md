# Add a new router (for Paschal)

You need: a laptop, a network cable, the Cesspro admin login, and the new router plugged in with its internet
cable (port 1) and its hotspot set up.

1. **Panel, on the laptop:** Routers > the new lodge > **Add router** > **Download join file**.
   It goes to the laptop's Downloads. It works once, for one hour. Don't send it to anyone.
2. **Connect:** plug the laptop's cable into **port 2** of the router. Leave the internet cable in port 1.
3. **Open the router page:** in the laptop's web browser go to `192.168.88.1` (or the address you gave the router).
   Log in as **admin** with the router password you set when you set up the hotspot. Never set one? Use the password
   on the sticker under the router (empty on older routers). Winbox works too, with the same login.
4. **Put the file on the router:** in the router page open **Files** > **Upload** and pick `cesspro-join.rsc`.
   In Winbox, drag the file into the Files window.
5. **Run it:** still in the router page, click **Terminal** (top right; in Winbox, **New Terminal** on the left).
   This is the router's Terminal, not the laptop's own Terminal app. Type `/import cesspro-join.rsc` and press Enter.
6. Wait. It says **JOINED** in about 2 minutes. If it says **STOPPED**, it has cleaned up after itself: tap
   **Start again** in the panel and repeat from step 1.
7. **Panel:** it shows a serial number and model. Check them against the sticker under the router.
   Same? Tap **Yes, it matches**. Not the same? Tap **No, cancel** and tell CLEMENCE.
8. In about a minute the lodge shows **Online**. Unplug the laptop and test a guest login.

The file holds no password. It is only for a new router: on one of the first four lodges it stops and changes nothing.
