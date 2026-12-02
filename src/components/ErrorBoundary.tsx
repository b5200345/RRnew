import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../firebase';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
  isReadQuotaError: boolean;
  isPermissionError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
      isReadQuotaError: false,
      isPermissionError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let rawMessage = error.message || '發生未預期的錯誤';
    try {
      const parsed = JSON.parse(rawMessage);
      if (parsed && typeof parsed.error === 'string') {
        rawMessage = parsed.error;
      }
    } catch {
      // Keep plain error message
    }

    const lower = rawMessage.toLowerCase();
    const isQuotaError = lower.includes('quota exceeded');
    const isReadQuotaError = rawMessage.includes(
      "Quota exceeded for quota metric 'Free daily read units per project (free tier database)'"
    );
    const isPermissionError =
      lower.includes('missing or insufficient permissions') || lower.includes('permission-denied');

    return {
      hasError: true,
      errorMessage: rawMessage,
      isQuotaError,
      isReadQuotaError,
      isPermissionError,
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
      isReadQuotaError: false,
      isPermissionError: false,
    });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
            <div className="flex items-start gap-4">
              <div className="p-2.5 bg-red-50 text-red-700 rounded-lg shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-3 min-w-0">
                <h1 className="text-lg font-semibold text-slate-900">系統發生存取異常</h1>

                {this.state.isQuotaError ? (
                  <div className="text-sm text-slate-600 space-y-2 leading-relaxed">
                    <p>
                      資料庫今日免費使用額度已達上限，額度將於隔日自動重設。詳細方案可參考
                      Firebase Firestore 定價說明（Spark 方案 Enterprise 版本）。
                    </p>
                    {this.state.isReadQuotaError && (
                      <p className="text-xs font-mono break-all text-slate-500">
                        https://console.firebase.google.com/project/{FIREBASE_PROJECT_ID}
                        /firestore/databases/{FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true
                      </p>
                    )}
                  </div>
                ) : this.state.isPermissionError ? (
                  <p className="text-sm text-slate-600 leading-relaxed">
                    目前登入帳號沒有執行此操作的權限，或工作階段已過期。請重新整理頁面或確認登入帳號身份。
                  </p>
                ) : (
                  <p className="text-sm text-slate-600 leading-relaxed">
                    資料同步過程中出現異常，請重新整理頁面以恢復連線。
                  </p>
                )}

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={this.handleReset}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4" />
                    重新整理頁面
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
