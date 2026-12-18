use std::ptr;
use windows_sys::Win32::Foundation::{GetLastError, FILETIME};
use windows_sys::Win32::Security::Credentials::{
    CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
    CRED_TYPE_GENERIC,
};

const MAX_CREDENTIAL_BYTES: usize = 5_120;
const ERROR_NOT_FOUND: u32 = 1_168;

struct CredentialGuard(*mut CREDENTIALW);

impl Drop for CredentialGuard {
    fn drop(&mut self) {
        unsafe { CredFree(self.0.cast()) };
    }
}

fn target_name(provider_id: &str) -> Result<Vec<u16>, String> {
    let valid = provider_id.len() == 36
        && provider_id.bytes().enumerate().all(|(index, byte)| {
            if [8, 13, 18, 23].contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    if !valid {
        return Err("The AI provider identifier is invalid.".to_string());
    }

    Ok(format!("TROJAN/AI/{provider_id}")
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect())
}

pub fn store_api_key(provider_id: &str, api_key: &str) -> Result<(), String> {
    let target = target_name(provider_id)?;
    let bytes = api_key.trim().as_bytes();
    if bytes.is_empty() || bytes.len() > MAX_CREDENTIAL_BYTES {
        return Err("The API key must be between 1 byte and 5 KiB.".to_string());
    }
    if api_key.contains('\0') {
        return Err("The API key contains an unsupported null character.".to_string());
    }

    let credential = CREDENTIALW {
        Flags: 0,
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_ptr() as *mut u16,
        Comment: ptr::null_mut(),
        LastWritten: FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        },
        CredentialBlobSize: bytes.len() as u32,
        CredentialBlob: bytes.as_ptr() as *mut u8,
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        AttributeCount: 0,
        Attributes: ptr::null_mut(),
        TargetAlias: ptr::null_mut(),
        UserName: ptr::null_mut(),
    };

    if unsafe { CredWriteW(&credential, 0) } == 0 {
        return Err(format!(
            "Windows Credential Manager could not save the API key (error {}).",
            unsafe { GetLastError() }
        ));
    }
    Ok(())
}

pub fn read_api_key(provider_id: &str) -> Result<Option<String>, String> {
    let target = target_name(provider_id)?;
    let mut credential = ptr::null_mut();
    if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) } == 0 {
        let error = unsafe { GetLastError() };
        if error == ERROR_NOT_FOUND {
            return Ok(None);
        }
        return Err(format!(
            "Windows Credential Manager could not read the API key (error {error})."
        ));
    }
    if credential.is_null() {
        return Err("Windows Credential Manager returned an empty credential.".to_string());
    }

    let credential = CredentialGuard(credential);
    let record = unsafe { &*credential.0 };
    if record.CredentialBlobSize == 0
        || record.CredentialBlobSize as usize > MAX_CREDENTIAL_BYTES
        || record.CredentialBlob.is_null()
    {
        return Err("Windows Credential Manager returned an invalid API key.".to_string());
    }
    let bytes = unsafe {
        std::slice::from_raw_parts(record.CredentialBlob, record.CredentialBlobSize as usize)
    };
    let api_key = std::str::from_utf8(bytes)
        .map_err(|_| "The saved API key is not valid UTF-8.".to_string())?
        .to_string();
    Ok(Some(api_key))
}

pub fn delete_api_key(provider_id: &str) -> Result<(), String> {
    let target = target_name(provider_id)?;
    if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
        let error = unsafe { GetLastError() };
        if error == ERROR_NOT_FOUND {
            return Ok(());
        }
        return Err(format!(
            "Windows Credential Manager could not delete the API key (error {error})."
        ));
    }
    Ok(())
}
