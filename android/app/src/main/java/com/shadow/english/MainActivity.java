package com.shadow.english;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.shadow.english.plugins.FolderPicker;
import com.shadow.english.plugins.NativeUtils;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FolderPicker.class);
        registerPlugin(NativeUtils.class);
        super.onCreate(savedInstanceState);
        // 注意：这里不在启动时申请任何权限。
        // 麦克风权限在用户第一次点击“开始录音”（并看过用途说明）之后，
        // 由 WebView 的 getUserMedia 触发系统权限弹窗（Capacitor 会处理）。
    }
}
