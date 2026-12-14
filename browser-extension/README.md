# ApplyPilot FM Assist (Chrome)

Fast chat + **Autofill** on Greenhouse (including iframes) and other ATS pages.

## Install / reload

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select this `browser-extension` folder  
   (If already loaded: click **Reload**, then refresh the job page)
4. Open the popup → **Sync profile from API** → keep **Always on** + **Autofill when ATS form opens**

## Greenhouse note

Company career pages embed `job-boards.greenhouse.io` in an iframe. This extension uses `all_frames: true` and force-reinjects on Greenhouse navigations. If the teal **FM** is missing, open the popup → **Force inject this tab**.

## Use

- **Autofill** fills name, email, phone, city, education, GPA, years exp, sponsorship=No, preferred office=Bangalore, privacy checkbox, etc. in under a second (local, no RAG wait)
- Chat / presets for situational questions → Mac FM (`:8787`) then cloud (10s cap)
