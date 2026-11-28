// SPDX-License-Identifier: GPL-3.0-or-later
package app.bifrost.services;

import app.bifrost.services.ServiceStatus;

oneway interface IBifrostServiceCallback {
    void onClipboardChanged(String text, String html, boolean isSensitive);
    void onInputBlocked();
    void onStatusChanged(in ServiceStatus status);
}
