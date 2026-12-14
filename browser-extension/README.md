# ApplyPilot FM Assist (Chrome)

Fast chat + **Autofill** on Greenhouse (including iframes) and other ATS pages.

## Install / reload (required after every update)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select folder  
   `/Users/zubairishaq/AUtomated jobs/browser-extension`  
   (If already loaded: click **Reload** on ApplyPilot FM Assist)
4. Open a Greenhouse apply URL (or embed iframe), hard-refresh the page
5. Popup → **Sync profile from API** → **Force inject this tab**
6. You must see a teal **FM** bubble — often **inside** the Greenhouse form iframe (scroll the form; look bottom-right of the form area)

## Greenhouse dropdowns

Squarepoint / new Greenhouse boards use **react-select** (not HTML `<select>`). Autofill opens each control, types the answer, then **clicks the matching option**. Preferred office is a **checkbox** list (Bangalore).

## Use

- Tap **FM** → **Autofill**
- Still attach resume manually if needed
- Chat for situational questions → Mac `:8787` then cloud
