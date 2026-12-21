# Fill MyHR with the browser extension

The Duty Tracker extension adds a panel to MyHR's **Manage Personal Contributions** page. You paste
the report copied from the Duty Tracker app, and the extension enters the standby and overtime rows
for you. It never clicks **Save**, **Continue** or **Submit**: you review the rows and submit them
yourself.

![The extension panel in MyHR, with five imported rows on the left and the live MyHR rows on the right](images/myhr-extension.png)

## Before you start

- Install the [Duty Tracker app](../README.md#install) and record your on-call period in it.
- Check that you can sign in to MyHR and open **Manage Personal Contributions**.
- Choose a browser:

| Browser | Setup | Stays installed after a restart |
|---|---|---|
| Chrome, or another Chromium browser | Shortest | Yes |
| Firefox 128 or newer | Short | No, unless you install a [signed build](../extension/README.md#permanent-internal-distribution-firefox) |
| Safari 18 or newer on macOS | Needs full Xcode and Node.js | Yes, but an unsigned build must be allowed again after each restart |

Use Chrome if you have no preference.

## Clone the repository

The extension is not in a browser store. It has no build step in Chrome and Firefox, which load it
straight from a clone:

```bash
git clone https://github.com/marcelorodrigo/duty-tracker.git
```

The extension is the `extension` folder in the clone. Chrome loads it from there each time it starts,
so keep the clone where it is.

## Install the extension

### Chrome and Chromium browsers

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension` folder.
4. Reload MyHR if it was already open.

**Duty Tracker - MyHR Helper** now appears in the list of extensions.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `manifest.json` inside the `extension` folder.
3. Reload MyHR if it was already open.

Firefox removes a temporary add-on when it quits. Repeat these steps after each restart.

### Safari

Safari only runs extensions that are packaged inside a macOS app, so you build that app first.

1. Install Xcode from the App Store, open it once to finish its setup, and install
   [Node.js](https://nodejs.org).
2. From the root of the clone, build the app:

   ```bash
   ./extension/safari/build.sh --build
   ```

3. Open the app that you built:

   ```bash
   open "extension/safari/dist/DerivedData/Build/Products/Debug/Duty Tracker MyHR.app"
   ```

4. In Safari, open **Settings** -> **Advanced** and turn on **Show features for web developers**.
5. Turn on **Allow Unsigned Extensions**. Depending on the Safari version, it is in the **Develop**
   menu or under **Settings** -> **Developer**. Safari turns it off when it quits, so repeat this
   step after each restart.
6. Open **Settings** -> **Extensions**, enable **Duty Tracker MyHR**, and allow it on
   `fa-evrw-saasfaprod1.fa.ocs.oraclecloud.com`.
7. Reload MyHR if it was already open.

To sign the app and avoid step 5, see the
[Safari section of the extension README](../extension/README.md#safari-18-or-newer-macos).

## Fill in your hours

1. In the Duty Tracker app, open the on-call period, open its **Report** segment and click
   **Copy for MyHR**. The app confirms with "Report copied for MyHR".
2. In the browser, open MyHR -> **Manage Personal Contributions**. The **Duty Tracker → MyHR Helper**
   panel appears above the contributions table. Pane 1, on the left, holds the rows to import. Pane 2,
   on the right, shows the rows in MyHR.
3. Click **Paste Clipboard** and allow clipboard access if the browser asks. Your rows appear in
   pane 1 as `Pending`. In Safari, use **Paste JSON** instead: paste into the text box, then click
   **Load Pasted JSON**.
4. Check for rows that are already in MyHR. Pane 2 lists only `New` rows at first, so click
   **Show Processed** to include the others. If `New` rows have hidden values, click
   **Read hidden dates & hours**. In pane 1, clear the checkbox of any row you do not want to add.
5. Click **Test 1 row**. The extension fills one row through MyHR's own dialog. Check its plan,
   option, date and hours in pane 2.
6. Click **Fill selected → MyHR** to add the remaining selected rows. Leave the MyHR page alone while
   it runs. Click **Stop** if you need to interrupt it.
7. Review pane 2, then click **Continue** and **Submit** in MyHR yourself. To discard the rows
   instead, click **Cancel** in MyHR.

**Fill selected** only adds rows that the current filter shows. Select the **All** filter to include
every selected row.

### Avoid duplicate rows

The extension does not check whether a row in pane 1 is already in MyHR. These actions make rows that
you already added ready to fill again:

- clicking **Reset**, which returns `Added` rows to `Pending`
- pasting the report again, including after you reload the page
- clicking **Re-add** on an `Added` row

Compare with pane 2, with **Show Processed** on, before you fill again. To remove a duplicate, click **Delete** on its row in
pane 2.

### What each status means

| Status | Meaning | What to do |
|---|---|---|
| `Pending` | The row is not added yet. | Fill it when you are ready. |
| `Filling...` | The extension is entering the row. | Wait, or click **Stop**. |
| `Added` | The row is in MyHR's table, but not submitted. | Review it in pane 2. |
| `Error` | The row failed and the run stopped. | Read the message above the panes, fix the cause and fill again. |
| `Unconfirmed` | The extension confirmed MyHR's dialog, but could not verify that the row was added. | Look for the row in MyHR. If it is there, leave the status as it is: the extension does not fill `Unconfirmed` rows. If it is not there, click **Mark checked** to return the row to `Pending`, then fill it again. |

### Work with rows already in MyHR

- **Read hidden dates & hours** reads the dates and hours of `New` rows that pane 2 shows as `Hidden`
  or `?`, such as rows that you added by hand. It does not read processed rows. The button says
  **All details synced** when there is nothing to read.
- **Edit** and **Delete** act on the row in MyHR.
- **Show Processed** also lists the rows whose status is not `New`.
- **Show original MyHR view** switches to MyHR's own table. **Back to Duty Tracker view** returns to
  the panel.

## Troubleshooting

| Problem | Solution |
|---|---|
| The panel does not appear | Check that the extension is enabled and that you are on **Manage Personal Contributions**, then reload the page. In Firefox, load the add-on again if you restarted. In Safari, check **Allow Unsigned Extensions** and the site permission. |
| Only the panel's header bar shows | Click **Back to Duty Tracker view** or **Expand**. The extension remembers when you last chose MyHR's own view. |
| "Clipboard paste failed" | Click **Copy for MyHR** in the app again and retry. If the browser blocks the clipboard, click **Paste JSON**, paste into the text box and click **Load Pasted JSON**. |
| **Copy for MyHR** is missing | Open the period's **Report** segment. If the button is still missing, update the app from **Settings** -> **Updates**. |
| **Fill selected** is disabled | Select at least one `Pending` or `Error` row, and select the **All** filter. |
| A fill stops with an error | Click **Show log** to see the last step. |

If the problem remains, [open an issue](https://github.com/marcelorodrigo/duty-tracker/issues) with
your browser, the version shown in the panel header and the error message. Remove personal details
from any log or screenshot first.

## Update or remove the extension

To update, run `git pull` on `master` in the clone. Then:

- **Chrome:** click the reload icon on the extension's card in `chrome://extensions`, then reload MyHR.
- **Firefox:** load the temporary add-on again.
- **Safari:** run the build command again and open the new app.

To remove it, click **Remove** in `chrome://extensions` or `about:debugging`. In Safari, delete the
**Duty Tracker MyHR** app. Then delete the clone if you no longer need it.

## Privacy

The extension runs only on the MyHR site and makes no network requests of its own. Your report moves
from the app to the browser through the clipboard. The extension stores your choice of view in the
browser, and keeps the dates and hours it has read until you close the MyHR tab.
