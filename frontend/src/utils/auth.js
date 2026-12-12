import { useAuthStore } from "../store/auth";
import apiInstance from "./axios";
import jwt_decode from "jwt-decode";
import Cookie from "js-cookie";

export const login = async (email, password) => {
    try {
        const { data, status } = await apiInstance.post(`user/token/`, {
            email,
            password,
        });

        if (status === 200) {
            setAuthUser(data.access, data.refresh);
        }

        return { data, error: null, errorDetails: null };
    } catch (error) {
        let errorMessage = "Login failed. Please try again.";
        let errorDetails = {};
        
        if (error.response) {
            const { status, data } = error.response;
            
            if (status === 401) {
                errorMessage = data?.detail || "Invalid email or password. Please check your credentials.";
                errorDetails = {
                    status: 401,
                    detail: data?.detail,
                    rawData: data
                };
            } else if (status === 400) {
                errorMessage = data?.detail || data?.message || "Invalid login credentials.";
                errorDetails = {
                    status: 400,
                    detail: data?.detail,
                    message: data?.message,
                    rawData: data
                };
            } else if (status === 403) {
                errorMessage = "Akses akun ditolak. Silakan hubungi dukungan.";
            } else if (status >= 500) {
                errorMessage = "Kesalahan server. Silakan coba lagi nanti.";
            } else {
                errorMessage = data?.detail || data?.message || errorMessage;
            }
        } else if (error.request) {
            errorMessage = "Kesalahan jaringan. Silakan periksa koneksi Anda dan coba lagi.";
        } else {
            errorMessage = "Terjadi kesalahan yang tidak terduga. Silakan coba lagi.";
        }
        
        return { data: null, error: errorMessage, errorDetails };
    }
};

export const redirectUserByRole = (userData) => {
    try {
        // Handle both string role and user object (Phase 4.15 multi-role fix)
        let role = null;
        
        if (typeof userData === 'string') {
            // userData is a string role like 'instructor' or 'teacher'
            role = userData.toLowerCase().trim();
        } else if (userData && (userData.current_role || userData.role)) {
            // userData is a user object with current_role or role property
            const rawRole = userData.current_role || userData.role;
            if (typeof rawRole === 'string') {
                role = rawRole.toLowerCase().trim();
            }
        }
        
        if (!role) {
            // Default redirect for users without role
            window.location.href = '/student/dashboard/';
            return;
        }

        // Switch based on role (support both 'teacher' and 'instructor')
        switch (role) {
            case 'admin':
                window.location.href = '/admin/dashboard/';
                break;
            case 'teacher':
            case 'instructor':
                window.location.href = '/instructor/dashboard/';
                break;
            case 'student':
            default:
                window.location.href = '/student/dashboard/';
                break;
        }
    } catch (error) {
        // Fallback redirect
        window.location.href = '/student/dashboard/';
    }
};

export const register = async (full_name, email, password, password2) => {
    try {
        const { data } = await apiInstance.post(`user/register/`, {
            full_name,
            email,
            password,
            password2,
        });

        await login(email, password);
        return { data, error: null };
    } catch (error) {
        let errorMessage = "Registration failed. Please try again.";
        
        if (error.response?.data) {
            const errorData = error.response.data;
            
            // Handle field-specific errors
            if (errorData.full_name) {
                errorMessage = `Nama: ${Array.isArray(errorData.full_name) ? errorData.full_name.join(', ') : errorData.full_name}`;
            } else if (errorData.email) {
                errorMessage = `Email: ${Array.isArray(errorData.email) ? errorData.email.join(', ') : errorData.email}`;
            } else if (errorData.password) {
                errorMessage = `Password: ${Array.isArray(errorData.password) ? errorData.password.join(', ') : errorData.password}`;
            } else if (errorData.password2) {
                errorMessage = `Konfirmasi Password: ${Array.isArray(errorData.password2) ? errorData.password2.join(', ') : errorData.password2}`;
            } else if (errorData.non_field_errors) {
                errorMessage = Array.isArray(errorData.non_field_errors) ? errorData.non_field_errors.join(', ') : errorData.non_field_errors;
            } else if (errorData.detail) {
                errorMessage = errorData.detail;
            } else if (errorData.message) {
                errorMessage = errorData.message;
            } else {
                // If there are any other field errors, display them
                const fieldErrors = Object.keys(errorData).map(field => {
                    const errors = Array.isArray(errorData[field]) ? errorData[field].join(', ') : errorData[field];
                    return `${field}: ${errors}`;
                });
                if (fieldErrors.length > 0) {
                    errorMessage = fieldErrors.join('; ');
                }
            }
        }
        
        return {
            data: null,
            error: errorMessage,
        };
    }
};

export const logout = () => {
    try {
        // Set a flag to indicate we're logging out to prevent auth redirects
        sessionStorage.setItem('logging_out', 'true');

        // Notify backend non-blocking to mark user offline immediately
        try {
            const token = Cookie.get("access_token");
            if (token) {
                apiInstance.post("user/logout-status/", {}, {
                    headers: { Authorization: `Bearer ${token}` }
                }).catch(() => {});
            }
        } catch (e) {
            // Silent fail
        }
        
        // Clear cookies first - with proper error handling (remove both with and without path to ensure complete cleanup)
        try {
            Cookie.remove("access_token");
            Cookie.remove("access_token", { path: '/' });
            Cookie.remove("refresh_token");
            Cookie.remove("refresh_token", { path: '/' });
        } catch (cookieError) {
            // Silent fail
        }
        
        // Clear user state immediately
        const authStore = useAuthStore.getState();
        authStore.setUser(null);
        authStore.setLoading(false);
        
        // Clear any cached tokens in localStorage if they exist
        const itemsToRemove = [
            "access_token", "refresh_token", "user", "userData", 
            "profile", "wishlist", "cart"
        ];
        
        itemsToRemove.forEach(item => {
            try {
                localStorage.removeItem(item);
            } catch (e) {
                // Silent fail
            }
        });
        
        // Clear sessionStorage except our logout flag
        const loggingOut = sessionStorage.getItem('logging_out');
        // Preserve lastSuccessfulSyncTime from localStorage
        const lastSyncTime = localStorage.getItem('lastSuccessfulSyncTime');
        try {
            sessionStorage.clear();
            if (loggingOut) {
                sessionStorage.setItem('logging_out', 'true');
            }
        } catch (e) {
            // Silent fail
        }
        
        // Restore lastSuccessfulSyncTime after localStorage is cleared
        if (lastSyncTime) {
            try {
                localStorage.setItem('lastSuccessfulSyncTime', lastSyncTime);
            } catch (e) {
                // Silent fail
            }
        }
        
        // Enhanced redirect logic for better mobile/throttling support
        const performRedirect = () => {
            try {
                sessionStorage.removeItem('logging_out');
                // Use multiple fallback methods for better compatibility
                if (window.location.replace) {
                    window.location.replace('/');
                } else {
                    window.location.href = '/';
                }
            } catch (redirectError) {
                // Final fallback
                window.location.href = '/';
            }
        };
        
        // Adaptive timing based on connection speed
        const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        let delay = 100; // Default delay
        
        if (connection) {
            // Adjust delay based on connection speed
            if (connection.effectiveType === 'slow-2g') {
                delay = 500;
            } else if (connection.effectiveType === '2g') {
                delay = 300;
            } else if (connection.effectiveType === '3g') {
                delay = 200;
            }
        }
        
        // Use requestAnimationFrame for better timing
        requestAnimationFrame(() => {
            setTimeout(performRedirect, delay);
        });
        
    } catch (error) {
        // Emergency fallback - just redirect immediately
        try {
            sessionStorage.clear();
            window.location.href = '/';
        } catch (fallbackError) {
        }
    }
};

export const setUser = async () => {
    // Don't process auth if we're in the middle of logging out
    if (sessionStorage.getItem('logging_out') === 'true') {
        return;
    }
    
    const access_token = Cookie.get("access_token");
    const refresh_token = Cookie.get("refresh_token");

    if (!access_token || !refresh_token) {
        // If either token is missing, session is invalid - clean up any orphaned cookie as well
        try {
            Cookie.remove("access_token");
            Cookie.remove("access_token", { path: '/' });
            Cookie.remove("refresh_token");
            Cookie.remove("refresh_token", { path: '/' });
        } catch (cookieError) {
            // Silent fail
        }

        // Preserve lastSuccessfulSyncTime from localStorage
        const lastSyncTime = localStorage.getItem('lastSuccessfulSyncTime');
        
        // Clear everything if no tokens
        useAuthStore.getState().setUser(null);
        useAuthStore.getState().setLoading(false);
        
        // Clear specific items instead of everything to preserve important data
        const itemsToRemove = [
            "access_token", "refresh_token", "user", "userData", 
            "profile", "wishlist", "cart", "course_progress"
        ];
        
        itemsToRemove.forEach(item => {
            try {
                localStorage.removeItem(item);
            } catch (e) {
                // Silent fail
            }
        });
        
        sessionStorage.clear();
        
        // Restore lastSuccessfulSyncTime after cleanup
        if (lastSyncTime) {
            try {
                localStorage.setItem('lastSuccessfulSyncTime', lastSyncTime);
            } catch (e) {
                // Silent fail
            }
        }
        
        return;
    }

    if (isAccessTokenExpired(access_token)) {
        try {
            const response = await getRefreshToken(refresh_token);
            setAuthUser(response.data.access, response.data.refresh);
        } catch (error) {
            // Only logout if we're not already logging out
            if (sessionStorage.getItem('logging_out') !== 'true') {
                logout();
            }
        }
    } else {
        setAuthUser(access_token, refresh_token);
    }
};

export const setAuthUser = (access_token, refresh_token) => {
    // When storing tokens, the user is actively authenticating - always clear any stale logging_out flag
    sessionStorage.removeItem('logging_out');
    
    if (access_token && refresh_token) {
        // Determine secure cookie settings based on actual protocol.
        // Non-HTTPS environments cannot persist cookies with secure=true.
        const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        const isHttps = window.location.protocol === 'https:';
        const cookieOptions = {
            expires: 1,  // 1 day for access token
            secure: isHttps,
            sameSite: isHttps ? 'Strict' : 'Lax',
            path: '/'   // Crucial: ensure cookie is accessible across all application routes
        };

        Cookie.set("access_token", access_token, cookieOptions);
        Cookie.set("refresh_token", refresh_token, {
            ...cookieOptions,
            expires: 7,  // 7 days for refresh token
        });


        try {
            const decodedToken = jwt_decode(access_token);
            if (decodedToken) {
                
                // Merge with existing data rather than replace
                // This preserves full_name, role, nip from SSO responses
                const currentUser = useAuthStore.getState().allUserData;
                const mergedUser = {
                    // Start with current data (may have been set by SSO response)
                    ...currentUser,
                    // Override with decoded token data
                    ...decodedToken,
                    // Ensure user_id is set (primary identifier)
                    user_id: decodedToken.user_id || currentUser?.user_id
                };
                
                useAuthStore.getState().setUser(mergedUser);
            }
        } catch (error) {
            // Only logout if we're not already logging out
            if (sessionStorage.getItem('logging_out') !== 'true') {
                logout();
            }
        }
    } else {
        // Only logout if we're not already logging out
        if (sessionStorage.getItem('logging_out') !== 'true') {
            logout();
        }
    }
    useAuthStore.getState().setLoading(false);
};

// Variable to hold in-flight refresh promise, preventing parallel refresh race conditions (thundering herd)
let refreshTokenPromise = null;

export const getRefreshToken = async () => {
    // If a refresh is already in progress, return the existing promise so parallel callers wait for the same response
    if (refreshTokenPromise) {
        return refreshTokenPromise;
    }

    refreshTokenPromise = (async () => {
        try {
            const refresh_token = Cookie.get("refresh_token");
            
            if (!refresh_token) {
                throw new Error("No refresh token available");
            }
            
            const response = await apiInstance.post(`user/token/refresh/`, {
                refresh: refresh_token,
            });

            if (response?.data?.access) {
                // Update cookies and user state with new access token (and new refresh token if rotated)
                setAuthUser(response.data.access, response.data.refresh || refresh_token);
            }
            return response;
        } catch (error) {
            // Only force logout if the backend explicitly rejected the refresh token as invalid/blacklisted (401/400)
            if (error.response && (error.response.status === 401 || error.response.status === 400)) {
                if (sessionStorage.getItem('logging_out') !== 'true') {
                    logout();
                }
            }
            throw error;
        } finally {
            refreshTokenPromise = null;
        }
    })();

    return refreshTokenPromise;
};

export const isAccessTokenExpired = (access_token) => {
    // Check if token exists and is a valid non-empty string
    if (!access_token || typeof access_token !== 'string' || access_token.trim() === "") {
        return true;
    }

    try {
        const decodedToken = jwt_decode(access_token);
        const isExpired = decodedToken.exp < Date.now() / 1000;
        return isExpired;
    } catch (error) {
        return true; // Consider token expired if decoding fails
    }
};