const { createApp, ref, computed, watch, onMounted } = Vue;

createApp({
  setup() {
    if (!Auth.requireAuth()) return {};

    const loading = ref(true);
    const submitting = ref(false);
    const cartItems = ref([]);
    const form = ref({
      recipientName: '',
      recipientEmail: '',
      recipientAddress: '',
      shippingMethod: 'home',
      isRemoteArea: false,
      isUrgent: false
    });
    const shippingMethods = ref([
      { value: 'home', label: '宅配', baseFee: 120 },
      { value: 'cvs', label: '超商取貨', baseFee: 60 }
    ]);
    const shipping = ref({ freeShipping: false, baseFee: 0, remoteSurcharge: 0, urgentSurcharge: 0, shippingFee: 0 });
    const quoting = ref(false);
    const errors = ref({});

    const cartTotal = computed(function () {
      return cartItems.value.reduce(function (sum, item) {
        return sum + item.product.price * item.quantity;
      }, 0);
    });

    const currentMethodLabel = computed(function () {
      const m = shippingMethods.value.find(function (x) { return x.value === form.value.shippingMethod; });
      return m ? m.label : '';
    });

    // 運費由後端 Shipping 模組試算，確保與建立訂單時的計算一致
    let quoteSeq = 0;
    async function refreshShippingQuote() {
      const seq = ++quoteSeq;
      quoting.value = true;
      try {
        const params = new URLSearchParams({
          subtotal: String(cartTotal.value),
          shippingMethod: form.value.shippingMethod,
          isRemoteArea: String(form.value.isRemoteArea),
          isUrgent: String(form.value.isUrgent)
        });
        const res = await apiFetch('/api/shipping/quote?' + params.toString());
        if (seq === quoteSeq) shipping.value = res.data;
      } catch (e) {
        Notification.show('運費試算失敗', 'error');
      } finally {
        if (seq === quoteSeq) quoting.value = false;
      }
    }

    watch(
      function () { return [cartTotal.value, form.value.shippingMethod, form.value.isRemoteArea, form.value.isUrgent]; },
      refreshShippingQuote
    );

    function validate() {
      errors.value = {};
      if (!form.value.recipientName.trim()) errors.value.recipientName = '請輸入收件人姓名';
      if (!form.value.recipientEmail.trim()) {
        errors.value.recipientEmail = '請輸入 Email';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.recipientEmail)) {
        errors.value.recipientEmail = 'Email 格式不正確';
      }
      if (!form.value.recipientAddress.trim()) errors.value.recipientAddress = '請輸入收件地址';
      return Object.keys(errors.value).length === 0;
    }

    async function submitOrder() {
      if (!validate() || submitting.value) return;
      submitting.value = true;
      try {
        const res = await apiFetch('/api/orders', {
          method: 'POST',
          body: JSON.stringify(form.value)
        });
        Notification.show('訂單已建立，正在前往付款...', 'success');
        window.location.href = '/ecpay/payment/' + res.data.id;
      } catch (err) {
        Notification.show(err?.data?.message || '訂單建立失敗', 'error');
      } finally {
        submitting.value = false;
      }
    }

    onMounted(async function () {
      try {
        const res = await apiFetch('/api/cart');
        cartItems.value = res.data.items;
        if (cartItems.value.length === 0) {
          window.location.href = '/cart';
          return;
        }
        apiFetch('/api/shipping/methods').then(function (r) {
          shippingMethods.value = r.data.methods;
        }).catch(function () {});
      } catch (e) {
        window.location.href = '/cart';
        return;
      }
      loading.value = false;
    });

    return {
      loading, submitting, quoting, cartItems, form, errors, cartTotal,
      shippingMethods, shipping, currentMethodLabel, submitOrder
    };
  }
}).mount('#app');
