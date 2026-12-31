package cn.tsuki.studyflow;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

// 仅向系统安装器只读暴露缓存目录中的单个更新安装包，无需引入外部库。
public class UpdateProvider extends ContentProvider {
    static final String AUTHORITY = "cn.tsuki.studyflow.updates";
    static final String APK_NAME = "StudyFlow.apk";
    static final Uri APK_URI = Uri.parse("content://" + AUTHORITY + "/" + APK_NAME);

    static File updateFile(android.content.Context context) {
        File dir = new File(context.getCacheDir(), "updates");
        return new File(dir, APK_NAME);
    }

    private File resolveAllowed(Uri uri) throws FileNotFoundException {
        if (uri == null || !AUTHORITY.equals(uri.getAuthority()) || !("/" + APK_NAME).equals(uri.getPath())) {
            throw new FileNotFoundException("Disallowed update URI");
        }
        try {
            File dir = new File(getContext().getCacheDir(), "updates").getCanonicalFile();
            File file = updateFile(getContext()).getCanonicalFile();
            if (!file.getParentFile().equals(dir) || !file.isFile()) {
                throw new FileNotFoundException("Update APK not found");
            }
            return file;
        } catch (IOException e) {
            throw new FileNotFoundException("Unable to resolve update APK");
        }
    }

    @Override public boolean onCreate() {
        return true;
    }

    @Override public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        try {
            File file = resolveAllowed(uri);
            String[] cols = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            Object[] row = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = APK_NAME;
                else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = file.length();
            }
            MatrixCursor cursor = new MatrixCursor(cols, 1);
            cursor.addRow(row);
            return cursor;
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) {
            throw new FileNotFoundException("Read-only provider");
        }
        return ParcelFileDescriptor.open(resolveAllowed(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException();
    }

    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException();
    }
}
