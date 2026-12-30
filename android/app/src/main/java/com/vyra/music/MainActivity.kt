package com.vyra.music

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private var server: VyraServer? = null
    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback
        filePathCallback = null
        if (cb == null) return@registerForActivityResult
        val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        cb.onReceiveValue(if (uri != null) arrayOf(uri) else null)
    }

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            server?.rescan()
            webView.evaluateJavascript("window.vyra && window.vyra.actions.refresh()", null)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#000000")
        window.navigationBarColor = Color.parseColor("#000000")
        volumeControlStream = AudioManager.STREAM_MUSIC

        val srv = VyraServer(applicationContext, 0)
        srv.start(60000, false)
        server = srv
        val port = srv.listeningPort

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#000000"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = true
                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            }
            webViewClient = WebViewClient()
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    callback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = callback
                    return try {
                        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                        fileChooserLauncher.launch(Intent.createChooser(intent, "Wybierz plik"))
                        true
                    } catch (_: Throwable) {
                        filePathCallback = null
                        false
                    }
                }
            }
        }
        setContentView(webView)
        webView.loadUrl("http://127.0.0.1:$port/")

        requestAudioPermissionIfNeeded()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    """(function(){
                        if (window.vyra && window.vyra.closeZenLyricsFullscreen && window.vyra.closeZenLyricsFullscreen()) {
                            return 'handled';
                        }
                        var ids = ['whatsnew-modal','auth-modal','floating-search','cmd-palette','tempo-drawer','eq-drawer','queue-drawer','lyrics-drawer','zen-overlay'];
                        for (var i = 0; i < ids.length; i++) {
                            var el = document.getElementById(ids[i]);
                            if (el && !el.hidden) {
                                document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
                                return 'handled';
                            }
                        }
                        var plModal = document.querySelector('.pl-modal-backdrop');
                        if (plModal) { plModal.remove(); return 'handled'; }
                        if (window.vyra && window.vyra.view === 'settings' && window.vyra.settingsMobileBack && window.vyra.settingsMobileBack()) {
                            return 'handled';
                        }
                        if (window.vyra && window.vyra.view && window.vyra.view !== 'home') {
                            window.vyra.actions.setView('home');
                            return 'handled';
                        }
                        return 'exit';
                    })()"""
                ) { res ->
                    if (res?.contains("exit") == true) {
                        moveTaskToBack(true)
                    }
                }
            }
        })
    }

    private fun requestAudioPermissionIfNeeded() {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
            audioPermLauncher.launch(perm)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try { server?.stop() } catch (_: Throwable) {}
        server = null
    }
}
