package com.ivtv.player

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView

class MainActivity : Activity() {

    private lateinit var rootContainer: FrameLayout
    private var webView: WebView? = null
    private var localServer: IvtvLocalServer? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0b0e11"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        setContentView(rootContainer)
        rootContainer.post { applyImmersiveMode() }

        try {
            WebView.setWebContentsDebuggingEnabled(true)
            val wv = WebView(this).apply {
                setBackgroundColor(Color.parseColor("#0b0e11"))
                isFocusable = true
                isFocusableInTouchMode = true
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    allowFileAccess = true
                    allowContentAccess = true
                    useWideViewPort = true
                    loadWithOverviewMode = true
                    mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                    cacheMode = WebSettings.LOAD_DEFAULT
                    userAgentString =
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
                }

                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                        return false
                    }

                    @Deprecated("Deprecated in Java")
                    override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                        return false
                    }
                }

                webChromeClient = object : WebChromeClient() {
                    override fun onPermissionRequest(request: PermissionRequest?) {
                        if (request == null) return
                        val wantsMic = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                        if (wantsMic && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                            checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                        ) {
                            pendingWebPermissionRequest = request
                            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 901)
                            return
                        }
                        runOnUiThread {
                            try {
                                request.grant(request.resources)
                            } catch (_: Exception) {}
                        }
                    }

                    override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                        if (customView != null) {
                            callback?.onCustomViewHidden()
                            return
                        }
                        customView = view
                        customViewCallback = callback
                        rootContainer.addView(
                            view,
                            FrameLayout.LayoutParams(
                                FrameLayout.LayoutParams.MATCH_PARENT,
                                FrameLayout.LayoutParams.MATCH_PARENT
                            )
                        )
                        applyImmersiveMode()
                    }

                    override fun onHideCustomView() {
                        customView?.let { rootContainer.removeView(it) }
                        customView = null
                        customViewCallback?.onCustomViewHidden()
                        customViewCallback = null
                        applyImmersiveMode()
                    }
                }
            }

            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)
            wv.addJavascriptInterface(AndroidYouTubeAuthBridge(), "AndroidYouTubeAuth")

            webView = wv
            rootContainer.addView(wv)
            wv.requestFocus()

            // Start the embedded local HTTP/HLS server on a background thread (never on UI thread)
            Thread {
                try {
                    val server = IvtvLocalServer(assets, filesDir)
                    val serverPort = server.start()
                    localServer = server
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            webView?.loadUrl("http://127.0.0.1:$serverPort/?theater=1&v=141")
                        }
                    }
                } catch (e: Exception) {
                    runOnUiThread {
                        showStartupError("Local server failed to start:\n${e.message}")
                    }
                }
            }.start()
        } catch (e: Exception) {
            showStartupError("IVTV could not initialize WebView:\n${e.message}")
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_CHANNEL_UP -> {
                    dispatchWebKey("]")
                    return true
                }
                KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                    dispatchWebKey("[")
                    return true
                }
                KeyEvent.KEYCODE_PAGE_UP -> {
                    dispatchWebKey("PageUp")
                    return true
                }
                KeyEvent.KEYCODE_PAGE_DOWN -> {
                    dispatchWebKey("PageDown")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY,
                KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                    dispatchWebKey("MediaPlayPause")
                    return true
                }
                KeyEvent.KEYCODE_GUIDE -> {
                    dispatchWebKey("g")
                    return true
                }
                KeyEvent.KEYCODE_MENU -> {
                    dispatchWebKey("ContextMenu")
                    return true
                }
                KeyEvent.KEYCODE_VOICE_ASSIST,
                KeyEvent.KEYCODE_SEARCH,
                KeyEvent.KEYCODE_ASSIST -> {
                    dispatchWebKey("BrowserSearch")
                    return true
                }
                KeyEvent.KEYCODE_INFO -> {
                    dispatchWebKey("i")
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun dispatchWebKey(key: String) {
        val escaped = key.replace("\\", "\\\\").replace("'", "\\'")
        webView?.evaluateJavascript(
            "window.dispatchEvent(new KeyboardEvent('keydown', { key: '$escaped', bubbles: true, cancelable: true }));",
            null
        )
    }

    private fun showStartupError(message: String) {
        val tv = TextView(this).apply {
            text = message
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#0b0e11"))
            gravity = Gravity.CENTER
            setPadding(48, 48, 48, 48)
            textSize = 15f
        }
        rootContainer.removeAllViews()
        rootContainer.addView(
            tv,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
    }

    private fun applyImmersiveMode() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.insetsController?.let { controller ->
                    controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                    controller.systemBarsBehavior =
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                }
            } else {
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = (
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        or View.SYSTEM_UI_FLAG_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    )
            }
        } catch (_: Exception) {
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveMode()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (customView != null) {
            customViewCallback?.onCustomViewHidden()
            return
        }
        val wv = webView
        if (wv != null) {
            // Let Remote Guide / Voice HUD / Menu / Quick Surf / TV Guide / Description overlays close first on TV remote Back
            wv.evaluateJavascript(
                "(function(){ var rg = document.getElementById('remote-guide-modal'); var vh = document.getElementById('theater-voice-hud'); var mm = document.getElementById('theater-more-menu-wrapper'); var s = document.getElementById('theater-surf-drawer'); var g = document.getElementById('theater-side-guide'); var d = document.getElementById('theater-program-desc-hud'); var open = (rg && rg.classList.contains('active')) || (vh && !vh.classList.contains('hidden')) || (mm && mm.classList.contains('open')) || (s && !s.classList.contains('collapsed')) || (g && g.classList.contains('open')) || (d && !d.classList.contains('hidden')); if (open) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return 'closed'; } return 'exit'; })()"
            ) { result ->
                if (result != "\"closed\"") {
                    runOnUiThread {
                        if (wv.canGoBack()) {
                            wv.goBack()
                        } else {
                            @Suppress("DEPRECATION")
                            super.onBackPressed()
                        }
                    }
                }
            }
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 901) {
            val req = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (req != null) {
                if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    try { req.grant(req.resources) } catch (_: Exception) {}
                } else {
                    try { req.deny() } catch (_: Exception) {}
                }
            }
        }
    }

    inner class AndroidYouTubeAuthBridge {
        @JavascriptInterface
        fun openGoogleLogin() {
            runOnUiThread {
                showGoogleSignInDialog()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showGoogleSignInDialog() {
        val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        val container = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0b0e11"))
        }
        val loginWebView = WebView(this).apply {
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                userAgentString =
                    "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
            }
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    val currentUrl = url.orEmpty()
                    if (currentUrl.contains("music.youtube.com") || currentUrl.contains("www.youtube.com")) {
                        val ytmCookies = CookieManager.getInstance().getCookie("https://music.youtube.com").orEmpty()
                        val ytCookies = CookieManager.getInstance().getCookie("https://www.youtube.com").orEmpty()
                        val merged = listOf(ytmCookies, ytCookies).filter { it.isNotBlank() }.joinToString("; ")
                        if (merged.contains("SAPISID") || merged.contains("__Secure-3PAPISID")) {
                            CookieManager.getInstance().flush()
                            val escaped = merged.replace("\\", "\\\\").replace("'", "\\'")
                            webView?.evaluateJavascript(
                                "window.onAndroidYouTubeCookieSynced && window.onAndroidYouTubeCookieSynced('$escaped');",
                                null
                            )
                            dialog.dismiss()
                        }
                    }
                }
            }
        }
        container.addView(
            loginWebView,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )
        dialog.setContentView(container)
        dialog.show()
        loginWebView.loadUrl("https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F")
    }

    override fun onDestroy() {
        localServer?.stop()
        webView?.destroy()
        webView = null
        super.onDestroy()
    }
}
