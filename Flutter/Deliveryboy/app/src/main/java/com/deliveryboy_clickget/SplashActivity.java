package com.deliveryboy_clickget;

import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.preference.PreferenceManager;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.Animation;
import android.view.animation.AnimationUtils;
import android.widget.ImageView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.app.AppCompatDelegate;

import com.deliveryboy_clickget.Utils.BackendDiscovery;
import com.deliveryboy_clickget.Utils.CommonUtilities;

public class SplashActivity extends AppCompatActivity {
    SharedPreferences sharedPreferences;
    ImageView middle_icon;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The app is designed light only; don't let a phone in dark mode recolour it.
        AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_NO);
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        this.getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (getSupportActionBar() != null) {
            getSupportActionBar().hide();
        }
        setContentView(R.layout.activity_splash);

        middle_icon = findViewById(R.id.middle_icon);
        sharedPreferences = PreferenceManager.getDefaultSharedPreferences(getApplicationContext());

        // Load the logo animation
        Animation logoAnim = AnimationUtils.loadAnimation(this, R.anim.logo_animation);

        // Start the logo animation
        middle_icon.startAnimation(logoAnim);

        // Leave after the animation (5 seconds) and once the backend has been found on the Wi-Fi.
        BackendDiscovery.ensureBackend(this, this::onSplashStepDone);
        new Handler().postDelayed(this::onSplashStepDone, 5000);
    }

    private int splashStepsDone = 0;

    private void onSplashStepDone() {
        if (++splashStepsDone < 2 || isFinishing()) return;
        if (!sharedPreferences.getBoolean(CommonUtilities.USER_LOGIN_STATUS, false)) {
            Intent loginIntent = new Intent(getApplicationContext(), SentotpActivity.class);
            startActivity(loginIntent);
            finish();
        } else {
            Intent loginIntent = new Intent(getApplicationContext(), MainActivity.class);
            startActivity(loginIntent);
            finish();
        }
    }
}
