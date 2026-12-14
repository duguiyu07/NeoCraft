package cn.neocraft.security;

import org.bouncycastle.crypto.generators.SCrypt;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;

public class LegacyPasswords implements PasswordEncoder {
    private static final HexFormat HEX = HexFormat.of();
    private final SecureRandom random = new SecureRandom();

    @Override
    public String encode(CharSequence rawPassword) {
        byte[] salt = new byte[16];
        random.nextBytes(salt);
        return HEX.formatHex(salt) + ":" + HEX.formatHex(derive(rawPassword, salt));
    }

    @Override
    public boolean matches(CharSequence rawPassword, String saved) {
        if (saved == null || !saved.matches("(?i)[0-9a-f]{32}:[0-9a-f]{128}") || rawPassword.length() > 512) return false;
        byte[] salt = HEX.parseHex(saved.substring(0, 32));
        byte[] expected = HEX.parseHex(saved.substring(33));
        return MessageDigest.isEqual(derive(rawPassword, salt), expected);
    }

    private byte[] derive(CharSequence rawPassword, byte[] salt) {
        return SCrypt.generate(rawPassword.toString().getBytes(StandardCharsets.UTF_8), salt, 16384, 8, 1, 64);
    }
}

