package com.goelectric.go_electric_client

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.IOException

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            "go_electric/intake_capture",
        ).setMethodCallHandler { call, result ->
            if (call.method != "recognize") {
                result.notImplemented()
                return@setMethodCallHandler
            }
            val path = call.argument<String>("path")
            if (path == null) {
                result.error("invalid_image", "No camera image was supplied", null)
                return@setMethodCallHandler
            }
            recognize(path, result)
        }
    }

    private fun recognize(path: String, result: MethodChannel.Result) {
        val image = try {
            val file = File(path).canonicalFile
            val cachePrefix = cacheDir.canonicalPath + File.separator
            if (!file.path.startsWith(cachePrefix) || !file.isFile) {
                result.error("invalid_image", "Camera image is unavailable", null)
                return
            }
            InputImage.fromFilePath(this, Uri.fromFile(file))
        } catch (_: IOException) {
            result.error("invalid_image", "Camera image cannot be read", null)
            return
        }
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer.process(image)
            .addOnSuccessListener { text -> result.success(text.text) }
            .addOnFailureListener { result.error("recognition_failed", "No text could be read", null) }
            .addOnCompleteListener { recognizer.close() }
    }
}
