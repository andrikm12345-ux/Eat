package dev.andrikm12345.eat;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;

import java.util.LinkedHashSet;

final class GalleryPicker {
    private GalleryPicker() {}

    static boolean supports(String[] types) {
        // The shared web photo fields use exactly this filter. Other file pickers keep their types.
        return types != null && types.length == 1 && "image/*".equalsIgnoreCase(types[0]);
    }

    static Intent createIntent(boolean multiple) {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    static Uri[] selectedFiles(Intent result) {
        if (result == null) return null;
        LinkedHashSet<Uri> selection = new LinkedHashSet<>();
        ClipData clip = result.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                addContentUri(selection, clip.getItemAt(i).getUri());
            }
        }
        // A provider can return a single selection as data or as a one-element ClipData.
        addContentUri(selection, result.getData());
        return selection.isEmpty() ? null : selection.toArray(new Uri[0]);
    }

    private static void addContentUri(LinkedHashSet<Uri> selection, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme())) selection.add(uri);
    }
}
