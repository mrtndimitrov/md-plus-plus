package app.mdplusplus;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MdNativePlugin.class); // files, drafts, keys, requests (mobile/web/mobile-api.js)
        super.onCreate(savedInstanceState);
    }
}
