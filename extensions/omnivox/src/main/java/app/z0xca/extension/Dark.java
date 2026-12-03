package app.z0xca.extension;

import android.content.Context;
import android.util.Log;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

import org.json.JSONObject;

/**
 * Runtime side of the dark theme. The patch adds this class as an extension DEX and calls
 * {@link #inject(WebView)} from the vendor's own {@code onPageFinished} for every page load.
 *
 * The colours are decided in the page, not here: dark.css sets the base and dark.js repaints the
 * documents. tweaks.css carries the UI options; the patch always writes it, empty when both
 * options are off.
 *
 * Nothing throws out of this class. A missing asset, a dead WebView or a bad document must leave
 * the app working and light, not crash it.
 */
public final class Dark {

    private static final String TAG = "OMNIVOX-DARK";
    private static final String DIR = "omnivox/";
    private static final int CANVAS = 0xFF0B0C0E;
    private static final String CANVAS_CSS = "#0b0c0e";

    /** Asset text by name. A missing asset is cached as null, so it is not reopened per load. */
    private static final Map<String, String> ASSETS = new HashMap<>();

    private Dark() {
    }

    /** Called from the patched onPageFinished, after the vendor has loaded the page. */
    public static void inject(WebView web) {
        try {
            // The vendor also runs this method for a bare WebView it creates only to print a
            // page (OVXWebViewActivity.l). That one is not attached to a window when it prints,
            // so it is skipped here; otherwise printed documents would come out dark.
            if (!web.isAttachedToWindow()) {
                Log.d(TAG, "not attached to a window, skipping (print WebView)");
                return;
            }

            // Dark behind the page from this load on; the first load of an activity shows the
            // vendor window (AppCompat.Light) until this runs.
            web.setBackgroundColor(CANVAS);

            Context context = web.getContext();
            String cssSource = asset(context, DIR + "dark.css");
            String jsSource = asset(context, DIR + "dark.js");
            if (cssSource == null || jsSource == null) {
                Log.w(TAG, "payload missing (css=" + (cssSource == null ? "no" : "yes")
                        + ", js=" + (jsSource == null ? "no" : "yes") + ")");
                return;
            }

            String source = script(cssSource, jsSource, asset(context, DIR + "tweaks.css"));
            web.evaluateJavascript(source, result -> {
                // The page script runs when the inline element is appended; an exception in it
                // does not reach this thread. dark.js sets __omnivoxReady last, so the result
                // tells a finished pass from one that threw.
                if (result != null
                        && (result.contains("error:") || result.contains("incomplete:"))) {
                    Log.w(TAG, "page script failed: " + result);
                }
            });
        } catch (RuntimeException e) {
            Log.w(TAG, "inject failed", e);
        }
    }

    private static String asset(Context context, String name) {
        if (!ASSETS.containsKey(name)) {
            ASSETS.put(name, read(context, name));
        }
        return ASSETS.get(name);
    }

    private static String read(Context context, String name) {
        try (InputStream in = context.getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int read;
            while ((read = in.read(buf)) != -1) {
                out.write(buf, 0, read);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            Log.w(TAG, "cannot read " + name, e);
            return null;
        }
    }

    /**
     * One evaluateJavascript call for the document and every same-origin frame.
     *
     * The document is hidden before the stylesheet is added and revealed by dark.js at the end of
     * its first pass. This runs after the page was painted, so the load that fired onPageFinished
     * was already light on screen; every repaint after it is dark.
     */
    private static String script(String cssSource, String jsSource, String tweaksSource) {
        return "(function(){try{"
                + "var CSS=" + JSONObject.quote(cssSource)
                + ",JS=" + JSONObject.quote(jsSource)
                + ",TRIM=" + JSONObject.quote(tweaksSource == null ? "" : tweaksSource) + ";"
                + "var n=0;"
                + "function apply(d){"
                + "if(!d||!d.documentElement){return;}"
                + "try{d.documentElement.style.setProperty('background-color','" + CANVAS_CSS + "','important');}catch(e){}"
                + "try{d.documentElement.style.setProperty('visibility','hidden','important');}catch(e){}"
                // The reveal is scheduled here, in the same evaluation that hides, so a page
                // cannot stay invisible if dark.js never runs (a content policy, a broken
                // asset). dark.js reveals earlier when it does run.
                + "try{setTimeout(function(){try{d.documentElement.style.removeProperty('visibility');}catch(e){}},1200);}catch(e){}"
                + "var s=d.getElementById('omnivox-dark-style');"
                + "if(!s){s=d.createElement('style');s.id='omnivox-dark-style';"
                + "(d.head||d.documentElement).appendChild(s);}"
                + "if(s.textContent!==CSS){s.textContent=CSS;}"
                + "if(TRIM){var q=d.getElementById('omnivox-tweak-style');"
                + "if(!q){q=d.createElement('style');q.id='omnivox-tweak-style';"
                + "(d.head||d.documentElement).appendChild(q);}"
                + "if(q.textContent!==TRIM){q.textContent=TRIM;}}"
                + "if(!d.getElementById('omnivox-dark-script')){"
                + "var t=d.createElement('script');t.id='omnivox-dark-script';t.textContent=JS;"
                + "(d.head||d.documentElement).appendChild(t);"
                + "}else{"
                + "try{d.documentElement.style.removeProperty('visibility');}catch(e){}"
                + "}"
                + "n++;}"
                + "apply(document);"
                + "for(var i=0;i<window.frames.length;i++){"
                + "try{apply(window.frames[i].document);}catch(e){}}"
                + "return (window.__omnivoxReady ? 'ok:' : 'incomplete:')+n;"
                + "}catch(e){return 'error:'+e;}})()";
    }
}
