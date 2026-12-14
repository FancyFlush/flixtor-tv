package dev.personal.flixtortv

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class SecureApiCredentials(context: Context) {
    private val preferences = context.getSharedPreferences("api_credentials", Context.MODE_PRIVATE)
    private val names = setOf("trakt", "omdb")

    @Synchronized
    fun set(name: String, value: String) {
        require(name in names)
        require(value.length in 1..256 && value.none { Character.isISOControl(it) })
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val encrypted = cipher.iv + cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8))
        check(preferences.edit().putString(name, Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit())
    }

    @Synchronized
    fun get(name: String): String? {
        require(name in names)
        val stored = preferences.getString(name, null) ?: return null
        val encrypted = Base64.decode(stored, Base64.NO_WRAP)
        require(encrypted.size > GCM_IV_BYTES)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(GCM_TAG_BITS, encrypted.copyOfRange(0, GCM_IV_BYTES)))
        return String(cipher.doFinal(encrypted.copyOfRange(GCM_IV_BYTES, encrypted.size)), StandardCharsets.UTF_8)
    }

    @Synchronized
    fun remove(name: String) {
        require(name in names)
        check(preferences.edit().remove(name).commit())
    }

    @Synchronized
    fun status() = names.associateWith(preferences::contains)

    private fun key(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEY_STORE).apply { load(null) }
        (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEY_STORE)
        generator.init(KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build())
        return generator.generateKey()
    }

    private companion object {
        const val ANDROID_KEY_STORE = "AndroidKeyStore"
        const val KEY_ALIAS = "dev.personal.flixtortv.api-credentials"
        const val GCM_IV_BYTES = 12
        const val GCM_TAG_BITS = 128
    }
}
