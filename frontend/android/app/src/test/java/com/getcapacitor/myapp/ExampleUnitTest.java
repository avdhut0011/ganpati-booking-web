package com.getcapacitor.myapp;

import static org.junit.Assert.assertTrue;
import java.io.File;
import java.nio.file.Files;
import org.junit.Test;

public class ExampleUnitTest {
    @Test
    public void packagedApplicationUsesHttpsAndLocalAssets() throws Exception {
        File assets = new File("src/main/assets");
        String config = Files.readString(new File(assets, "capacitor.config.json").toPath());
        assertTrue(config.contains("com.sadichha.ganpatibooking"));
        assertTrue(config.contains("https"));
        assertTrue(new File(assets, "public/index.html").isFile());
    }
}
